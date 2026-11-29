import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { MiconComponent } from '../micon/micon.component';
import { MealPlan, PlanMeal, mealGuests } from '../../services/meal-plan.model';

/**
 * Read-only, day-by-day view of a multi-day meal plan (cart, checkout, payment).
 * `items` is the booking's menuSelection, used for dish names and current (caterer) prices.
 */
@Component({
  selector: 'app-meal-plan-summary',
  standalone: true,
  imports: [CommonModule, RouterModule, MiconComponent],
  template: `
  <div class="mps" [class.compact]="compact">
    <div class="mps-head">
      <div>
        <span class="mps-eyebrow">Meal plan</span>
        <b>{{ plan.days.length }} day{{ plan.days.length > 1 ? 's' : '' }} · {{ mealCount }} meal{{ mealCount > 1 ? 's' : '' }}</b>
        <small>{{ range }}</small>
      </div>
      <a *ngIf="editLink" [routerLink]="editLink" class="mps-edit"><app-micon name="edit" [size]="13"></app-micon> Edit plan</a>
    </div>
    <div class="mps-day" *ngFor="let d of plan.days; let i = index">
      <button type="button" class="mps-day-head" (click)="toggle(i)">
        <span class="mps-date"><b>{{ dayNum(d.date) }}</b><small>{{ mon(d.date) }}</small></span>
        <span class="mps-day-title"><b>Day {{ i + 1 }}</b><small>{{ meals(d.meals) }}</small></span>
        <span class="mps-day-total" *ngIf="showPrices">₹{{ dayTotal(d.meals) | number:'1.0-0' }}</span>
        <app-micon [name]="open.has(i) ? 'chevron-down' : 'chevron-right'" [size]="16"></app-micon>
      </button>
      <div class="mps-meals" *ngIf="open.has(i)">
        <div class="mps-meal" *ngFor="let m of d.meals">
          <div class="mps-meal-head"><b>{{ m.slotName }}</b><span>{{ guests(m) | number }} guests · {{ m.veg }} veg / {{ m.nonVeg }} non-veg</span></div>
          <div class="mps-dishes"><span *ngFor="let id of m.itemIds" [class.rm]="removable">{{ name(id) }}<button *ngIf="removable" type="button" class="mps-x" (click)="remove(d.date, m, id)" [attr.aria-label]="'Remove ' + name(id)" [title]="'Remove ' + name(id)"><app-micon name="x" [size]="11" [stroke]="2.6"></app-micon></button></span></div>
        </div>
      </div>
    </div>
  </div>`,
  styles: [`
  :host { display: block; }
  .mps { border: 1px solid #f0e8e0; border-radius: 18px; overflow: hidden; background: #fff; font-family: 'Outfit', sans-serif; }
  .mps-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 14px 16px; background: #fff7f0; border-bottom: 1px solid #f6e4d3; }
  .mps-eyebrow { display: block; font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: #e87f2c; }
  .mps-head b { display: block; font-size: 15px; color: #1d1611; }
  .mps-head small { font-size: 12px; color: #8b8079; }
  .mps-edit { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; font-weight: 700; color: #cf6a19; text-decoration: none; padding: 6px 10px; border-radius: 10px; background: #fff; border: 1px solid #f9cfaa; white-space: nowrap; }
  .mps-edit:hover { background: #e87f2c; color: #fff; border-color: #e87f2c; }
  .mps-day { border-bottom: 1px dashed #efe7df; }
  .mps-day:last-child { border-bottom: 0; }
  .mps-day-head { width: 100%; display: flex; align-items: center; gap: 12px; padding: 11px 16px; border: 0; background: transparent; text-align: left; cursor: pointer; color: #4a3f37; font-family: inherit; }
  .mps-day-head:hover { background: #fcfaf8; }
  .mps-date { width: 40px; height: 40px; border-radius: 11px; background: #1d1611; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; line-height: 1; flex: none; }
  .mps-date b { font-size: 15px; }
  .mps-date small { font-size: 9px; text-transform: uppercase; opacity: .7; margin-top: 2px; letter-spacing: .06em; }
  .mps-day-title { flex: 1; min-width: 0; }
  .mps-day-title b { display: block; font-size: 13.5px; color: #1d1611; }
  .mps-day-title small { display: block; font-size: 11.5px; color: #8b8079; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mps-day-total { font-size: 13px; font-weight: 700; color: #cf6a19; }
  .mps-meals { padding: 0 16px 12px 68px; display: grid; gap: 10px; }
  .mps-meal-head { display: flex; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 5px; }
  .mps-meal-head b { font-size: 12.5px; color: #1d1611; }
  .mps-meal-head span { font-size: 11px; color: #8b8079; }
  .mps-dishes { display: flex; flex-wrap: wrap; gap: 5px; }
  .mps-dishes span { font-size: 11.5px; background: #f6f1ec; border-radius: 99px; padding: 3px 9px; color: #4a3f37; display: inline-flex; align-items: center; gap: 5px; transition: background .15s; }
  .mps-dishes span.rm { padding: 3px 4px 3px 10px; }
  .mps-dishes span.rm:hover { background: #fdecec; }
  .mps-x { width: 18px; height: 18px; border-radius: 50%; border: 0; background: #fff; color: #8b8079; display: grid; place-items: center; cursor: pointer; padding: 0; transition: .15s; }
  .mps-x:hover { background: #c62828; color: #fff; }
  .compact .mps-meals { padding-left: 16px; }
  `]
})
export class MealPlanSummaryComponent {
  @Input({ required: true }) plan!: MealPlan;
  @Input() items: any[] = [];
  @Input() editLink: any[] | null = null;
  @Input() showPrices = true;
  @Input() compact = false;
  /** Show an x on every dish; the parent handles the removal. */
  @Input() removable = false;
  @Output() removeDish = new EventEmitter<{ date: string; slotId: number; slotName: string; itemId: number; lastInMeal: boolean }>();
  open = new Set<number>([0]);

  private get byId() { return new Map((this.items || []).map((i: any) => [Number(i.menu_item_id || i.id), i])); }
  get mealCount() { return this.plan.days.reduce((a, d) => a + d.meals.length, 0); }
  get range() {
    const f = (s: string) => this.parse(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    const first = this.plan.days[0]?.date, last = this.plan.days[this.plan.days.length - 1]?.date;
    return first ? (first === last ? f(first) : `${f(first)} – ${f(last)}`) : '';
  }
  parse(s: string) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  dayNum(s: string) { return this.parse(s).getDate(); }
  mon(s: string) { return this.parse(s).toLocaleDateString('en-IN', { month: 'short' }); }
  guests(m: PlanMeal) { return mealGuests(m); }
  name(id: number) { return this.byId.get(id)?.name || 'Dish'; }
  meals(ms: PlanMeal[]) { return ms.map(m => `${m.slotName} (${m.itemIds.length})`).join(' · '); }
  dayTotal(ms: PlanMeal[]) {
    const map = this.byId;
    return ms.reduce((a, m) => a + m.itemIds.reduce((b, id) => b + (Number(map.get(id)?.price) || 0), 0) * mealGuests(m), 0);
  }
  remove(date: string, m: PlanMeal, itemId: number) {
    this.removeDish.emit({ date, slotId: m.slotId, slotName: m.slotName, itemId, lastInMeal: m.itemIds.length === 1 });
  }
  toggle(i: number) { this.open.has(i) ? this.open.delete(i) : this.open.add(i); }
}
