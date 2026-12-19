# GMCP `Ide` package

Out-of-band mudlib editing over GMCP: browse, open, save with a compile
check, clone, delete, and advisory locks. This document is the protocol
specification, version 1. It is written so a MUD can implement the server
side without reference to any existing implementation. Merentha runs the
reference server.

The client side in this repository is `src/ts/core/ideClient.ts` (protocol)
and `src/ts/panel/idePanel.ts` (UI).

## Transport and conventions

- Messages are ordinary GMCP frames (telnet option 201):
  `IAC SB 201 Ide.<Message> <json object> IAC SE`. The package name and the
  JSON are separated by one space. JSON is UTF-8.
- **Correlation.** A request may carry `ref`, a non-zero number chosen by the
  client. The reply, or the `Ide.Error` sent instead of it, must echo the same
  `ref`. A `ref` of 0 or no `ref` means the client does not expect a
  correlated reply.
- **Booleans** are sent by the server as `0` / `1`. The client treats any
  truthy value as true.
- **Paths** are absolute, `/`-separated, with no `.` or `..` segments, no
  empty segments, and no trailing slash. The server must canonicalize and
  reject anything else with `badrequest`.
- **Sizes** are byte counts of the UTF-8 content. **Times** are Unix seconds.
- **Hashes** are lowercase hex SHA-256 of the UTF-8 bytes of the whole file
  content (see `hashAlgo` below).
- Unknown `Ide.*` messages get `Ide.Error` with code `badrequest`.

## Authorization

There is no login step in the protocol. The MUD connection is already
authenticated, so the server decides per request, from the character on that
connection:

1. Whether the character may use the IDE at all (for example, creators only).
   Requests from anyone else are ignored.
2. The character's **scopes**: a list of directory prefixes, each ending in
   `/`, that the character may touch. A typical policy is `["/"]` for admins
   and `["/realms/<name>/"]` for other creators.

Every request with a `path` is refused with `denied` unless the canonical
path starts with one of the scopes (or is a scope root itself, so it can be
listed). Compute the scopes on every request rather than caching them at
`Hello`, so a privilege change takes effect immediately.

Recommended on top of that:

- Apply the game's normal file read/write permission checks as well.
- Refuse sensitive paths for everyone regardless of scope (player save
  files, secrets, TLS keys, logs).
- Keep an audit log of every write, delete, clone and denial.

## Session

The client sends `Core.Supports.Add ["Ide 1"]` and then `Ide.Hello {ref}`.
The server replies `Ide.Welcome`:

```json
{
  "ref": 1,
  "version": 1,
  "scopes": ["/realms/kal/"],
  "features": ["clone"],
  "limits": { "maxChunk": 1024, "maxFile": 500000, "hashAlgo": "sha256" }
}
```

| Field | Meaning |
|---|---|
| `version` | Protocol version, `1`. |
| `scopes` | The character's scopes. The client shows them as the roots of its file tree. |
| `features` | Optional capabilities the server implements. Omit it or send `[]` for none. Defined so far: `"clone"`. |
| `limits.maxChunk` | Largest `data` string the client may put in one frame, measured in bytes **after JSON escaping**. |
| `limits.maxFile` | Largest file, in bytes, the server will open or save. |
| `limits.hashAlgo` | `"sha256"`. If the client does not recognise the value it omits the optional `hash` fields. |

Choosing `maxChunk`: it must be small enough that a whole frame fits the
server's inbound GMCP buffer. A `Save` frame carries the path, two hashes and
JSON overhead on top of `data`, so leave a few hundred bytes of headroom. A
driver that silently drops an oversized frame will usually desynchronize its
telnet parser and lose the connection on the next message, so err low.

The client sends `Hello` when the IDE panel is opened without a session: the
first time, and again after a reconnect. A server that does not implement the package simply never
answers and the request times out.

## Requests

| Request | Payload | Reply |
|---|---|---|
| `Hello` | | `Ide.Welcome` |
| `List` | `path` | `Ide.Dir` |
| `Stat` | `path` | `Ide.FileInfo` |
| `Open` | `path` | one or more `Ide.Content` |
| `Save` | `path`, `data`, `baseHash?`, `hash?`, `noReload?` | `Ide.SaveResult` |
| `SaveBegin` | `path`, `txn`, `chunks`, `size?`, `baseHash?`, `hash?`, `noReload?` | none |
| `SaveChunk` | `txn`, `chunk`, `data` | none |
| `SaveCommit` | `txn` | `Ide.SaveResult` |
| `Check` | `path`, `data` | `Ide.CheckResult` |
| `Clone` | `path` | `Ide.CloneResult` (feature `clone`) |
| `Delete` | `path` | `Ide.DeleteResult` |
| `Mkdir` | `path` | `Ide.MkdirResult` |
| `Lock` | `path` | `Ide.LockResult` |
| `Unlock` | `path` | none |
| `Close` | `path` | none |

Every reply repeats `path` and `ref`. Requests marked "none" produce no
message on success and `Ide.Error` on failure.

### List

`Ide.Dir {path, entries}`. Each entry is
`{name, type: "file" | "dir", size, mtime}`; `size` is 0 for directories.
Errors: `notfound` when `path` is not a directory, `denied` when it cannot be
read. Hide the server's own scratch files (see [Save](#save)).

### Stat

`Ide.FileInfo {path, size, mtime, hash}`. Errors: `notfound`, `toolarge`,
`denied`.

### Open

The server sends the content as `chunks` messages of
`Ide.Content {path, hash, size, chunk, chunks, data}`, all with the request's
`ref`:

- `chunk` counts from 0. `chunks` is the total. `hash` and `size` describe the
  whole file and are the same on every chunk.
- An empty file is one chunk with `data: ""`.
- A chunk must not split a UTF-8 sequence. The client concatenates `data` in
  `chunk` order.
- Chunk 0 may carry `cloneable` (see [Clone](#clone)).

Errors: `badrequest` for a directory, `notfound`, `toolarge`, `denied`.
`Open` does not take a lock.

### Save

Payload:

| Field | Meaning |
|---|---|
| `data` | The complete new content. |
| `baseHash` | The `hash` the client got when it opened or last saved the file. Omitted when the client is creating a new file. |
| `hash` | Hash of `data`, optional. If present and it does not match what arrived, reply `badrequest`. |
| `noReload` | If true, write the file but do not reload the object. |

The server performs these steps in order and stops at the first failure:

1. `toolarge` if `data` exceeds `maxFile`. `badrequest` if `path` is a
   directory. `notfound` if the parent directory does not exist.
2. **Stale check.** If the file exists, `baseHash` must equal the hash of what
   is on disk now. If not, reply `Ide.Error` with code `stale` and
   `currentHash` set to the on-disk hash. If the file does not exist but a
   `baseHash` was sent, reply `stale` (it was deleted meanwhile).
3. **Lock check.** `locked` if another character holds the advisory lock, or
   is editing the file in the game's own line editor. The message should name
   them.
4. **Compile check**, for source files only (`.c` on an LPC MUD). Compile
   `data` without touching the real file. The reference approach is to write
   it to a hidden scratch file in the same directory (so relative includes
   and inherits resolve identically), load that, collect the compiler output,
   then destroy the scratch object and delete the file. If it does not
   compile, **write nothing** and reply
   `Ide.SaveResult {path, ok: 0, compiled: 0, reloaded: 0, diagnostics}`.
5. Write the file. `denied` if that fails.
6. **Reload.** If the file was compiled and `noReload` is not set, reload the
   object so the game uses the new code. Skip the reload when the character
   is in the middle of the line editor or an input prompt, because running a
   command on their behalf would disturb it.
7. Reply `Ide.SaveResult` and send `Ide.Event` `modified` to other IDE users.

`Ide.SaveResult`:

```json
{
  "ref": 7,
  "path": "/realms/kal/sword.c",
  "ok": 1,
  "newHash": "<hash of the content now on disk>",
  "compiled": 1,
  "reloaded": 1,
  "cloneable": 1,
  "diagnostics": []
}
```

- `compiled` is 0 for files that are not compile-checked (headers, text).
- `reloaded` is 1 only if the object is loaded after step 6.
- `newHash` becomes the client's `baseHash` for its next save.
- `diagnostics` may hold warnings even when `ok` is 1.
- `cloneable` is optional (see [Clone](#clone)).

A **diagnostic** is `{path, line, col, severity, message}`. `severity` is
`"error"` or `"warning"`. `line` is 1-based, or 0 when the compiler gave no
line. `col` is 0 if unknown. `path` is the file the message refers to, which
can be an included file; it must name the real file, never the scratch file.

### Chunked save

When `data` would exceed `maxChunk`, the client sends the same save as a
transaction:

1. `SaveBegin {path, txn, chunks, size?, baseHash?, hash?, noReload?}`. `txn`
   is a string the client makes unique per connection. `chunks` is the number
   of chunks to follow. `size` is the client's approximate size, for an early
   `toolarge` only. `hash` covers the whole assembled content.
2. `SaveChunk {txn, chunk, data}` for `chunk` = 0, 1, 2, … in order.
3. `SaveCommit {txn, ref}`.

Server rules:

- Transactions are per connection. Authorize `path` at `SaveBegin`.
- A chunk whose number is not the next expected one: discard the transaction
  and reply `badrequest`. If the accumulated data exceeds `maxFile`: discard
  and reply `toolarge`.
- At `SaveCommit`: `badrequest` if the transaction is unknown or expired, if
  chunks are missing, or if `hash` was given and does not match the assembled
  content. Otherwise run the [Save](#save) steps and reply `Ide.SaveResult`
  with the commit's `ref`.
- Expire a transaction that receives nothing for 120 seconds, and drop
  transactions when the connection goes away.

`SaveBegin` and `SaveChunk` are sent without `ref`, so an error for them
arrives uncorrelated; the client then sees the commit fail.

### Check

Runs step 4 of [Save](#save) only. Reply
`Ide.CheckResult {path, ok, diagnostics}`. Errors: `badrequest` if the file
type is not compile-checked or `data` is missing, `toolarge`.

`Check` has no chunked form, so content larger than `maxChunk` cannot be sent
reliably. The reference client does not currently call it.

### Clone

Optional; advertise `"clone"` in `features`. Creates an instance of the
saved object for the character, exactly as the game's own clone command
would (the reference server runs that command on the character's behalf, so
logging, room messages and placement are identical).

Server steps:

1. `badrequest` if the file is not a source file. `notfound` if it does not
   exist. `busy` if the character is in the line editor or an input prompt.
2. Load the object if it is not loaded. `loadfailed` if it will not load.
3. `notcloneable` if it is not something that should be cloned (see below).
4. Clone it and reply.

`Ide.CloneResult`:

```json
{ "ref": 9, "path": "/realms/kal/sword.c", "ok": 1,
  "object": "/realms/kal/sword#123", "where": "inventory" }
```

- `object` identifies the new instance. `where` is `"inventory"` if it ended
  up carried by the character and `"environment"` if it was placed in their
  room.
- If the clone fails at runtime, reply `ok: 0` with a `message`. The detailed
  error goes to the character's normal game output.

**`cloneable`.** `Ide.Content` (chunk 0) and `Ide.SaveResult` may carry
`cloneable`, telling the client whether to offer Clone for the file:

- `1`: the object is a normal game object (item, container, monster).
- `0`: it is not, for example a room or a daemon, or the file is not a source
  file.
- **absent**: the server does not know, because the object is not currently
  loaded. Do not load an object just to answer this; loading runs its setup
  code.

The reference rule is "inherits the base object and does not inherit the
base room". The client treats absent as unknown and keeps Clone enabled
unless the source text itself directly inherits a room or daemon base. Clone
always acts on the file on disk, so the client saves a modified buffer first.

### Delete

Deletes a file, or a directory if it is empty. Reply
`Ide.DeleteResult {path, ok: 1}` and send `Ide.Event` `deleted` to other IDE
users. Errors: `notfound`, `badrequest` for a non-empty directory, `locked`
(same rule as Save), `denied`. Deleting a file also releases its lock.

### Mkdir

Creates a directory, including missing parents. Reply
`Ide.MkdirResult {path, ok: 1}` and send `Ide.Event` `created`. Errors:
`badrequest` if the path already exists, `denied`.

### Lock, Unlock, Close

Locks are advisory, per path, and expire on their own (600 seconds in the
reference server). They exist so two people do not save over each other;
`Open` neither requires nor takes one.

- `Lock`: if nobody else holds it, take or refresh it and reply
  `Ide.LockResult {path, ok: 1, expires}`, then send `Ide.Event` `lockTaken`.
  If someone else holds it, reply `{path, ok: 0, holder}`.
- `Unlock`: release the lock if the caller holds it and send `Ide.Event`
  `lockReleased`. Otherwise do nothing.
- `Close`: the client closed its tab. Same effect as `Unlock`.

If the game has its own line editor, make the two aware of each other: refuse
IDE saves on a file someone has open there, and have the editor respect IDE
locks.

## Unsolicited messages

**`Ide.Event {type, path, who}`** is sent to every other character with an
IDE session (anyone who has made an `Ide` request on a live connection), never
to the one who caused it. `who` is the acting character's name. `type` is one
of `modified`, `created`, `deleted`, `lockTaken`, `lockReleased`.

**`Ide.Error {code, message, path?, ref?, currentHash?}`** replaces the
normal reply when a request fails. `message` is human-readable and shown to
the user as is.

| Code | Meaning |
|---|---|
| `badrequest` | Malformed request, unknown message, wrong kind of path, hash mismatch, bad transaction. |
| `denied` | Outside the character's scopes, or the file operation was not permitted. |
| `notfound` | The file or directory does not exist. |
| `toolarge` | Content exceeds `maxFile`. |
| `stale` | The file changed since `baseHash`. Carries `currentHash`. |
| `locked` | Someone else holds the lock or is editing the file. |
| `busy` | The character is in the line editor or an input prompt (`Clone`). |
| `loadfailed` | The object would not load (`Clone`). |
| `notcloneable` | The object is a room, daemon or similar (`Clone`). |

## Client behaviour worth knowing

- Requests time out after 15 seconds; `Save`, `SaveCommit` and `Check` after
  60. During `Open`, the 15 seconds restart with each chunk received.
- On `stale`, the client offers to reload the server's version.
- The client assumes `maxChunk` 32768, `maxFile` 500000 and `sha256` if
  `limits` omits them. Always send them.
- The Clone button is shown only when `features` contains `"clone"`.
