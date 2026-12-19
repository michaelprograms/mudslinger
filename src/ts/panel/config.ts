import "./base.css";
import "./config.css";
import { EventHook } from "../core/event";
import { UserConfig } from "../core/userConfig";
import { initDrag } from "./base";

export const DEFAULT_FONT_SIZE = 14;

// value = CSS font-family stack; "" = browser/system default (no override).
// All picked from fonts commonly preinstalled on Windows/Mac/Linux, or with a
// metric-compatible fallback, so no webfont hosting/CDN is needed.
const FONT_FAMILIES: [string, string][] = [
    ["System Default", ""],
    ["Consolas", "Consolas, 'DejaVu Sans Mono', 'Courier New', monospace"],
    ["Bitstream Vera Sans Mono", "'Bitstream Vera Sans Mono', 'DejaVu Sans Mono', monospace"],
    ["DejaVu Sans Mono", "'DejaVu Sans Mono', monospace"],
    ["Menlo / Monaco", "Menlo, Monaco, monospace"],
    ["Cascadia Code", "'Cascadia Code', Consolas, monospace"],
    ["Courier New", "'Courier New', monospace"],
];

type PanelMode = 'float' | 'top' | 'bottom' | 'left' | 'right' | 'maximize';

export class ConfigWin {
    public EvtChangeFontSize = new EventHook<number>();
    public EvtChangeFontFamily = new EventHook<string>();

    private panel: HTMLElement;
    private titlebar: HTMLElement;
    private mode: PanelMode = 'float';
    private floatStyle = { top: '10%', left: '20%', width: '300px', height: '300px' };

    constructor() {
        this.panel = document.createElement('div');
        this.panel.className = 'mudpanel mudpanel-float';
        this.panel.hidden = true;
        this.panel.innerHTML = `
            <div class="mudpanel-titlebar">
                <span class="mudpanel-title">CONFIG</span>
                <span class="mudpanel-modes">
                    <button data-toggle="h"   title="Dock left / right">&#x25C0;&#x25B6;</button>
                    <button data-toggle="v"   title="Dock top / bottom">&#x25B2;&#x25BC;</button>
                    <button data-toggle="max" title="Float / Maximize">&#x26F6;</button>
                </span>
                <button class="mudpanel-close" title="Close">&#x2715;</button>
            </div>
            <div class="config-body">
                <label>Font Size (px)
                    <input type="number" class="config-font-size" min="8" max="48" step="1">
                </label>
                <label>Font
                    <select class="config-font-family">
                        ${FONT_FAMILIES.map(([label, value]) => `<option value="${value}">${label}</option>`).join('')}
                    </select>
                </label>
                <label><input type="checkbox" class="config-chk-utf8"> Enable UTF-8</label>
                <label><input type="checkbox" class="config-chk-trig"> Enable Triggers</label>
                <label><input type="checkbox" class="config-chk-alias"> Enable Aliases</label>
                <label><input type="checkbox" class="config-chk-echo"> Local echo</label>
                <label title="Off sends the line as typed, for commands that need a literal ;"><input type="checkbox" class="config-chk-stack"> Split typed commands on ;</label>
                <label><input type="checkbox" class="config-chk-movepad"> Show movement pad</label>
                <label><input type="checkbox" class="config-chk-vitals"> Show vitals gauges</label>
                <label><input type="checkbox" class="config-chk-chat"> Show chat window</label>
                <label><input type="checkbox" class="config-chk-body"> Show body panel</label>
            </div>
        `;
        document.body.appendChild(this.panel);

        this.titlebar = this.panel.querySelector('.mudpanel-titlebar') as HTMLElement;

        const sizeInput = this.panel.querySelector<HTMLInputElement>('.config-font-size')!;
        const familySelect = this.panel.querySelector<HTMLSelectElement>('.config-font-family')!;
        const chkUtf8   = this.panel.querySelector<HTMLInputElement>('.config-chk-utf8')!;
        const chkTrig   = this.panel.querySelector<HTMLInputElement>('.config-chk-trig')!;
        const chkAlias  = this.panel.querySelector<HTMLInputElement>('.config-chk-alias')!;
        const chkEcho   = this.panel.querySelector<HTMLInputElement>('.config-chk-echo')!;
        const chkStack  = this.panel.querySelector<HTMLInputElement>('.config-chk-stack')!;
        const chkMovePad = this.panel.querySelector<HTMLInputElement>('.config-chk-movepad')!;
        const chkVitals = this.panel.querySelector<HTMLInputElement>('.config-chk-vitals')!;
        const chkChat   = this.panel.querySelector<HTMLInputElement>('.config-chk-chat')!;
        const chkBody   = this.panel.querySelector<HTMLInputElement>('.config-chk-body')!;

        sizeInput.value  = String(UserConfig.getDef('fontSize', DEFAULT_FONT_SIZE));
        familySelect.value = UserConfig.getDef('fontFamily', '');
        chkUtf8.checked  = UserConfig.getDef('utf8Enabled',     true);
        chkTrig.checked  = UserConfig.getDef('triggersEnabled', true);
        chkAlias.checked = UserConfig.getDef('aliasesEnabled',  true);
        chkEcho.checked  = UserConfig.getDef('localEcho',       true);
        chkStack.checked = UserConfig.getDef('commandStacking', true);
        chkMovePad.checked = UserConfig.getDef('movementPad', false);
        chkVitals.checked = UserConfig.getDef('vitalsGaugesEnabled', true);
        chkChat.checked  = UserConfig.getDef('chatWindowEnabled', true);
        chkBody.checked  = UserConfig.getDef('bodyPanelEnabled', false);

        sizeInput.addEventListener('change', () => {
            const px = Math.max(8, Math.min(48, Number(sizeInput.value)));
            sizeInput.value = String(px);
            UserConfig.set('fontSize', px);
            this.EvtChangeFontSize.fire(px);
        });
        familySelect.addEventListener('change', () => {
            UserConfig.set('fontFamily', familySelect.value);
            this.EvtChangeFontFamily.fire(familySelect.value);
        });
        chkUtf8.addEventListener( 'change', () => UserConfig.set('utf8Enabled',     chkUtf8.checked));
        chkTrig.addEventListener( 'change', () => UserConfig.set('triggersEnabled', chkTrig.checked));
        chkAlias.addEventListener('change', () => UserConfig.set('aliasesEnabled',  chkAlias.checked));
        chkEcho.addEventListener( 'change', () => UserConfig.set('localEcho',       chkEcho.checked));
        chkStack.addEventListener('change', () => UserConfig.set('commandStacking', chkStack.checked));
        chkMovePad.addEventListener('change', () => UserConfig.set('movementPad', chkMovePad.checked));
        chkVitals.addEventListener('change', () => UserConfig.set('vitalsGaugesEnabled', chkVitals.checked));
        chkChat.addEventListener('change', () => UserConfig.set('chatWindowEnabled', chkChat.checked));
        chkBody.addEventListener('change', () => UserConfig.set('bodyPanelEnabled', chkBody.checked));

        this.applyFloatStyle();
        this.initModeButtons();
        this.initDrag();

        this.panel.addEventListener('mousedown', () => { this.bringToFront(); });
        this.panel.querySelector('.mudpanel-close')!
            .addEventListener('click', () => { this.panel.hidden = true; });
    }

    private bringToFront(): void {
        const max = Math.max(1000, ...Array.from(document.querySelectorAll<HTMLElement>('.mudpanel'))
            .map(p => parseInt(p.style.zIndex) || 0));
        this.panel.style.zIndex = String(max + 1);
    }

    private applyFloatStyle(): void {
        Object.assign(this.panel.style, this.floatStyle, { right: '', bottom: '' });
    }

    private clearPositionStyle(): void {
        Object.assign(this.panel.style, { top: '', left: '', right: '', bottom: '', width: '', height: '' });
    }

    private setMode(mode: PanelMode): void {
        if (this.mode === 'float') {
            this.floatStyle = {
                top:    this.panel.style.top    || '10%',
                left:   this.panel.style.left   || '20%',
                width:  this.panel.style.width  || '300px',
                height: this.panel.style.height || '200px',
            };
        }
        this.mode = mode;
        this.panel.className = `mudpanel mudpanel-${mode}`;
        this.titlebar.style.cursor = mode === 'float' ? 'move' : 'default';
        if (mode === 'float') { this.applyFloatStyle(); } else { this.clearPositionStyle(); }
        this.updateModeButtons();
    }

    private updateModeButtons(): void {
        this.panel.querySelector<HTMLElement>('[data-toggle="h"]')!
            .classList.toggle('active', this.mode === 'left' || this.mode === 'right');
        this.panel.querySelector<HTMLElement>('[data-toggle="v"]')!
            .classList.toggle('active', this.mode === 'top'  || this.mode === 'bottom');
        this.panel.querySelector<HTMLElement>('[data-toggle="max"]')!
            .classList.toggle('active', this.mode === 'maximize');
    }

    private initModeButtons(): void {
        this.panel.querySelector('[data-toggle="h"]')!.addEventListener('click', e => {
            e.stopPropagation();
            this.setMode(this.mode === 'left' ? 'right' : 'left');
        });
        this.panel.querySelector('[data-toggle="v"]')!.addEventListener('click', e => {
            e.stopPropagation();
            this.setMode(this.mode === 'top' ? 'bottom' : 'top');
        });
        this.panel.querySelector('[data-toggle="max"]')!.addEventListener('click', e => {
            e.stopPropagation();
            this.setMode(this.mode === 'maximize' ? 'float' : 'maximize');
        });
    }

    private initDrag(): void {
        initDrag(this.panel, this.titlebar, () => this.mode);
    }

    public show(): void {
        this.panel.hidden = false;
        this.bringToFront();
    }
}
