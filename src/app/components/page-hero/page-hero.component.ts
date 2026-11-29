import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

export interface HeroStat { value: string | number; label: string; }

/**
 * Dark page header banner (same look as the event planner and caterer pages):
 * back button, eyebrow, title, subtitle and optional stat boxes.
 */
@Component({
  selector: 'app-page-hero',
  standalone: true,
  imports: [CommonModule],
  template: `
  <section class="ph">
    <button class="ph-back" (click)="back.emit()" [attr.aria-label]="backLabel">
      <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M19 12H5m7 7-7-7 7-7" /></svg>
    </button>
    <div class="ph-main">
      <span class="ph-eyebrow" *ngIf="eyebrow">{{ eyebrow }}</span>
      <h1>{{ title }} <em *ngIf="highlight">{{ highlight }}</em></h1>
      <p *ngIf="subtitle">{{ subtitle }}</p>
    </div>
    <div class="ph-stats" *ngIf="stats?.length">
      <div *ngFor="let s of stats; trackBy: trackStat"><b>{{ s.value }}</b><span>{{ s.label }}</span></div>
    </div>
  </section>`,
  styles: [`
  :host { display: block; }
  @keyframes phDown { from { opacity: 0; transform: translateY(-12px); } to { opacity: 1; transform: none; } }
  .ph { position: relative; overflow: hidden; display: flex; align-items: center; gap: 20px; margin-bottom: 22px; padding: 16px 20px 16px 72px; border-radius: 20px; color: #fff; font-family: 'Outfit', sans-serif;
    background: radial-gradient(120% 140% at 85% 0%, rgba(232, 127, 44, .28) 0%, rgba(232, 127, 44, 0) 55%), linear-gradient(105deg, #1c0d06 0%, #2e1509 45%, #4a2010 80%, #5e2a12 100%);
    box-shadow: 0 1px 2px rgba(29, 22, 17, .04), 0 8px 24px rgba(29, 22, 17, .08); animation: phDown .5s cubic-bezier(.22, 1, .36, 1) both; }
  .ph-back { position: absolute; top: 50%; left: 18px; margin-top: -19px; width: 38px; height: 38px; border-radius: 12px; border: 1px solid rgba(255, 255, 255, .25); background: rgba(255, 255, 255, .12); color: #fff; display: grid; place-items: center; cursor: pointer; transition: background .2s; }
  .ph-back:hover { background: rgba(255, 255, 255, .22); }
  .ph-main { min-width: 0; }
  .ph-eyebrow { display: block; font-size: 11px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #ffc89a; }
  h1 { margin: 2px 0 0; font-size: 26px; font-weight: 800; letter-spacing: -.02em; line-height: 1.1; }
  h1 em { font-style: normal; color: #f6a35c; }
  p { margin: 4px 0 0; font-size: 13px; color: rgba(255, 255, 255, .7); }
  .ph-stats { margin-left: auto; display: flex; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
  .ph-stats div { min-width: 70px; padding: 7px 14px; border-radius: 12px; background: rgba(255, 255, 255, .1); border: 1px solid rgba(255, 255, 255, .16); backdrop-filter: blur(6px); }
  .ph-stats b { display: block; font-size: 16px; font-weight: 700; white-space: nowrap; }
  .ph-stats span { font-size: 10px; letter-spacing: .08em; text-transform: uppercase; opacity: .75; }
  @media (max-width: 900px) {
    .ph { flex-direction: column; align-items: stretch; gap: 12px; padding: 60px 16px 16px; }
    .ph-back { top: 16px; margin-top: 0; left: 16px; }
    h1 { font-size: 22px; }
    .ph-stats { margin-left: 0; justify-content: flex-start; }
    .ph-stats div { flex: 1; min-width: 0; }
  }`]
})
export class PageHeroComponent {
  @Input() eyebrow = '';
  @Input() title = '';
  @Input() highlight = '';
  @Input() subtitle = '';
  @Input() stats: HeroStat[] = [];
  @Input() backLabel = 'Back';
  @Output() back = new EventEmitter<void>();
  /** Parents pass a freshly built array on every render: track boxes by label so they are not recreated. */
  trackStat(_: number, s: HeroStat) { return s.label; }
}
