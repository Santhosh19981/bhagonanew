import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Location } from '@angular/common';
import { forkJoin, Subscription } from 'rxjs';
import { ApiService } from '../../services/api.service';
import { BookingService } from '../../services/booking.service';
import { ResponsiveService } from '../../services/responsive.service';
import { MealPlan, PlanDay, PlanMeal, mealGuests } from '../../services/meal-plan.model';

interface Slot { id: number; name: string; short_name: string; icon: string; start_time: string | null; end_time: string | null; course_ids: number[]; }
interface Combo { id: number; name: string; description: string | null; slot_ids: number[]; }
interface Course { id: number; name: string; image: string; }
interface CalCell { date: Date; iso: string; day: number; blank: boolean; past: boolean; tooFar: boolean; inRange: boolean; isStart: boolean; isEnd: boolean; preview: boolean; idx: number; }

type Diet = 'all' | 'veg' | 'nonveg';
const DRAFT_KEY = 'bhagona_meal_plan_draft';
const MAX_GUESTS_PER_MEAL = 10000;

@Component({
  selector: 'app-event-planner',
  templateUrl: './event-planner.component.html',
  styleUrl: './event-planner.component.scss'
})
export class EventPlannerComponent implements OnInit, OnDestroy {
  readonly steps = [
    { n: 1, title: 'Dates & Guests', hint: 'When and how many' },
    { n: 2, title: 'Meal Plan', hint: 'Meals for each day' },
    { n: 3, title: 'Choose Dishes', hint: 'Menu for every meal' },
    { n: 4, title: 'Review', hint: 'Check and edit' },
  ];
  readonly weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  readonly Math = Math;

  // ---- loading ----
  isLoading = true;
  loadError = '';
  isMobile = false;
  eventId: string = '';
  event: any = null;

  // ---- admin catalog ----
  slots: Slot[] = [];
  combos: Combo[] = [];
  courses: Course[] = [];
  maxDays = 15;
  private courseField = 'menu_subcategory_id';
  private dietField = 'menu_category_id';
  private dietTypeById = new Map<number, 'veg' | 'nonveg' | null>();
  private courseById = new Map<number, Course>();
  private slotById = new Map<number, Slot>();
  private itemById = new Map<number, any>();
  allItems: any[] = [];

  // ---- plan ----
  step = 1;
  plan: MealPlan = { startDate: '', endDate: '', defaultVeg: 0, defaultNonVeg: 0, days: [] };
  /** Dishes of a meal the customer switched off, restored if they switch it back on. */
  private removedMeals = new Map<string, PlanMeal>();
  private lastComboSlotIds: number[] | null = null;

  // ---- step 1: calendar ----
  viewMonth = new Date();
  pickStart: Date | null = null;
  pickEnd: Date | null = null;
  hoverDate: Date | null = null;
  calendarMonths: { label: string; cells: CalCell[] }[] = [];
  rangeShake = false;
  today = new Date();

  // ---- step 3: builder ----
  activeDay = 0;
  activeSlotId: number | null = null;
  activeCourseId: number | null = null;
  diet: Diet = 'all';
  search = '';
  visibleItems: any[] = [];
  dismissedCopyBanner = new Set<string>();
  cartOpen = false;
  failedImages = new Set<string>();

  // ---- modals ----
  copyOpen = false;
  copyTargets = new Set<number>();
  copyAddMissing = false;
  guestEdit: { day: number; slotId: number; veg: number; nonVeg: number; scope: 'meal' | 'slot' | 'all' } | null = null;

  // ---- vendor offer: "Add N guests" ----
  returnTo: string | null = null;
  offerGuestsNeeded = 0;
  private guestsAtOpen = 0;

  toast: { text: string; tone: 'info' | 'warn' | 'ok' } | null = null;
  private toastTimer: any;
  private sub = new Subscription();

  constructor(
    private api: ApiService,
    private booking: BookingService,
    private route: ActivatedRoute,
    private router: Router,
    private location: Location,
    private responsive: ResponsiveService
  ) {
    this.today.setHours(0, 0, 0, 0);
    this.viewMonth = new Date(this.today.getFullYear(), this.today.getMonth(), 1);
  }

  // =====================================================================
  // lifecycle & loading
  // =====================================================================

  ngOnInit() {
    this.sub.add(this.responsive.isMobile$.subscribe(m => { this.isMobile = m; this.buildCalendar(); }));
    const qp = this.route.snapshot.queryParamMap;
    const rt = qp.get('returnTo');
    // Offer flow: came from catering partners or chefs to add guests; go back there after saving.
    this.returnTo = rt === 'vendor-selection' || rt === 'chef-selection' ? rt : null;
    this.offerGuestsNeeded = this.returnTo ? Math.max(Math.floor(Number(qp.get('addGuests')) || 0), 0) : 0;

    this.sub.add(this.route.params.subscribe(p => {
      this.eventId = p['id'];
      if (!this.eventId) { this.router.navigate(['/events']); return; }
      this.load();
    }));
  }

  ngOnDestroy() {
    this.sub.unsubscribe();
    clearTimeout(this.toastTimer);
  }

  load() {
    this.isLoading = true;
    this.loadError = '';
    this.sub.add(forkJoin({
      event: this.api.getEventById(this.eventId),
      catalog: this.api.getMealPlanCatalog(),
      items: this.api.getMenuItems(),
    }).subscribe({
      next: ({ event, catalog, items }: any) => {
        if (!event?.status || !event.data) { this.router.navigate(['/events']); return; }
        this.event = { ...event.data, image: this.api.getImageUrl(event.data.display_url || event.data.image_url || event.data.image) };
        this.applyCatalog(catalog?.data);
        this.allItems = (items?.data || []).filter((i: any) => !i.status || String(i.status).toLowerCase() === 'active');
        this.itemById = new Map(this.allItems.map(i => [Number(i.menu_item_id || i.id), i]));
        this.restore();
        this.booking.updateEventBooking({ eventId: this.eventId, eventName: this.event.name });
        this.isLoading = false;
        this.buildCalendar();
      },
      error: (err) => {
        console.error('Planner load failed', err);
        this.isLoading = false;
        this.loadError = 'We could not load the menu right now. Please check your connection and try again.';
      }
    }));
  }

  private applyCatalog(c: any) {
    this.slots = (c?.slots || []).filter((s: Slot) => s.course_ids?.length);
    this.combos = (c?.combos || []).map((x: Combo) => ({ ...x, slot_ids: x.slot_ids.filter(id => this.slots.some(s => s.id === id)) }))
      .filter((x: Combo) => x.slot_ids.length);
    this.courses = c?.courses || [];
    this.maxDays = c?.max_days || 15;
    this.courseField = c?.course_field || 'menu_subcategory_id';
    this.dietField = c?.diet_field || 'menu_category_id';
    this.dietTypeById = new Map((c?.diets || []).map((d: any) => [Number(d.id), d.type]));
    this.courseById = new Map(this.courses.map(x => [Number(x.id), x]));
    this.slotById = new Map(this.slots.map(s => [s.id, s]));
  }

  /** Same event and still in the future: continue where the customer left off. Otherwise start fresh. */
  private restore() {
    const todayIso = this.iso(this.today);
    const existing = this.booking.getEventBooking();
    const sameEvent = !!existing?.eventId && String(existing.eventId) === String(this.eventId);

    let saved: MealPlan | null = null;
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      if (d && String(d.eventId) === String(this.eventId)) saved = d.plan;
    } catch { /* ignore broken draft */ }
    if (!saved && sameEvent && existing.mealPlan?.days?.length) saved = existing.mealPlan;

    if (!sameEvent && (existing?.eventId || existing?.menuSelection?.length)) {
      this.booking.clearEventBooking(); // a different event: drop the previous event's menu
    }

    if (saved && saved.startDate && saved.startDate >= todayIso) {
      this.plan = { ...saved, days: [] };
      this.pickStart = this.parse(saved.startDate);
      this.pickEnd = this.parse(saved.endDate || saved.startDate);
      this.viewMonth = new Date(this.pickStart.getFullYear(), this.pickStart.getMonth(), 1);
      this.plan.days = this.dateRange(this.pickStart, this.pickEnd).map(iso => {
        const old = saved!.days.find(d => d.date === iso);
        return { date: iso, meals: (old?.meals || []).filter(m => this.slotById.has(m.slotId)).map(m => ({ ...m, itemIds: m.itemIds.filter(id => this.itemById.has(id)) })) };
      });
      this.sortAllMeals();
      this.step = this.returnTo ? 1 : Math.min(Math.max(saved.step || 1, 1), this.maxReachableStep());
    } else {
      this.plan = { startDate: '', endDate: '', defaultVeg: 0, defaultNonVeg: 0, days: [] };
      this.step = 1;
    }
    this.guestsAtOpen = this.maxMealGuests() || this.defaultTotal;
    if (this.step === 3) this.ensureBuilderTarget();
  }

  // =====================================================================
  // helpers
  // =====================================================================

  iso(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
  parse(s: string) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
  private addDays(d: Date, n: number) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  private dateRange(a: Date, b: Date) { const out: string[] = []; for (let d = new Date(a); d <= b; d = this.addDays(d, 1)) out.push(this.iso(d)); return out; }
  daysBetween(a: Date, b: Date) { return Math.round((b.getTime() - a.getTime()) / 86400000); }

  slot(id: number | null) { return id == null ? undefined : this.slotById.get(id); }
  course(id: number | null) { return id == null ? undefined : this.courseById.get(id); }
  item(id: number) { return this.itemById.get(id); }
  itemId(i: any) { return Number(i.menu_item_id || i.id); }
  guests(m: PlanMeal) { return mealGuests(m); }
  dayLabel(i: number) { return `Day ${i + 1}`; }
  dayDate(day: PlanDay, fmt: 'short' | 'long' = 'short') {
    return this.parse(day.date).toLocaleDateString('en-IN', fmt === 'long'
      ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
  }
  fmtDate(s: string) { return s ? this.parse(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
  timeLabel(s?: Slot) {
    if (!s?.start_time) return '';
    const f = (t: string) => { const [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${ap}`; };
    return s.end_time ? `${f(s.start_time)} – ${f(s.end_time)}` : f(s.start_time);
  }
  itemImage(i: any) { return this.api.getImageUrl(i?.display_url || i?.image_url) || ''; }
  imgFailed(key: string) { this.failedImages.add(key); }
  dietOf(i: any): 'veg' | 'nonveg' | null {
    const t = this.dietTypeById.get(Number(i?.[this.dietField]));
    if (t) return t;
    const n = `${i?.name || ''}`.toLowerCase();
    return /chicken|mutton|fish|egg|prawn|meat/.test(n) ? 'nonveg' : null;
  }
  courseOfItem(i: any) { return this.courseById.get(Number(i?.[this.courseField])); }
  trackById(_: number, x: any) { return x?.id ?? x?.menu_item_id ?? x?.date ?? _; }
  /** Lists built from getters ({ d, i } wrappers) are new objects every render: track them by day index. */
  trackByIdx(_: number, x: { i: number }) { return x.i; }
  trackByMissing(_: number, x: { day: number; slotId: number }) { return x.day + ":" + x.slotId; }

  showToast(text: string, tone: 'info' | 'warn' | 'ok' = 'info') {
    this.toast = { text, tone };
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast = null, 2800);
  }

  private persist() {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ eventId: this.eventId, plan: { ...this.plan, step: this.step } })); } catch { }
  }

  private sortAllMeals() {
    const order = new Map(this.slots.map((s, i) => [s.id, i]));
    this.plan.days.forEach(d => d.meals.sort((a, b) => (order.get(a.slotId) ?? 99) - (order.get(b.slotId) ?? 99)));
  }

  // =====================================================================
  // stepper
  // =====================================================================

  get defaultTotal() { return (Number(this.plan.defaultVeg) || 0) + (Number(this.plan.defaultNonVeg) || 0); }
  get rangeReady() { return !!this.pickStart && !!this.pickEnd && this.plan.days.length > 0; }
  get guestsError(): string {
    if (this.defaultTotal > MAX_GUESTS_PER_MEAL) return `A meal can have at most ${MAX_GUESTS_PER_MEAL.toLocaleString('en-IN')} guests`;
    return '';
  }
  get step1Valid() { return this.rangeReady && this.defaultTotal > 0 && !this.guestsError; }
  get mealCount() { return this.plan.days.reduce((a, d) => a + d.meals.length, 0); }
  get step2Valid() { return this.step1Valid && this.mealCount > 0; }
  get incompleteMeals() {
    const out: { day: number; slotId: number; reason: 'dishes' | 'guests' }[] = [];
    this.plan.days.forEach((d, i) => d.meals.forEach(m => {
      if (!m.itemIds.length) out.push({ day: i, slotId: m.slotId, reason: 'dishes' });
      else if (!this.guests(m)) out.push({ day: i, slotId: m.slotId, reason: 'guests' });
    }));
    return out;
  }
  get planComplete() { return this.step2Valid && this.incompleteMeals.length === 0; }

  private maxReachableStep() { return this.step2Valid ? 4 : this.step1Valid ? 2 : 1; }
  canOpen(n: number) { return n <= 1 || (n === 2 && this.step1Valid) || (n >= 3 && this.step2Valid); }

  goStep(n: number) {
    if (!this.canOpen(n)) {
      this.showToast(n === 2 ? 'Pick your dates and guests first' : 'Choose at least one meal first', 'warn');
      return;
    }
    this.step = n;
    if (n === 3) this.ensureBuilderTarget();
    this.persist();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  goBack() {
    if (this.step > 1) this.goStep(this.step - 1);
    else this.location.back();
  }

  // =====================================================================
  // step 1: dates
  // =====================================================================

  buildCalendar() {
    const months = this.isMobile ? 1 : 2;
    const maxEnd = this.pickStart && !this.pickEnd ? this.addDays(this.pickStart, this.maxDays - 1) : null;
    this.calendarMonths = [];
    for (let k = 0; k < months; k++) {
      const first = new Date(this.viewMonth.getFullYear(), this.viewMonth.getMonth() + k, 1);
      const cells: CalCell[] = [];
      for (let i = 0; i < first.getDay(); i++) cells.push({ blank: true } as CalCell);
      const dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      for (let d = 1; d <= dim; d++) {
        const date = new Date(first.getFullYear(), first.getMonth(), d);
        const s = this.pickStart, e = this.pickEnd;
        const inRange = !!(s && e && date >= s && date <= e);
        cells.push({
          date, iso: this.iso(date), day: d, blank: false,
          past: date < this.today,
          tooFar: !!(maxEnd && date > maxEnd),
          inRange, preview: false,
          isStart: !!(s && +date === +s),
          isEnd: !!(e && +date === +e),
          idx: s ? this.daysBetween(s, date) : 0,
        });
      }
      this.calendarMonths.push({ label: first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }), cells });
    }
  }

  get canPrevMonth() { return this.viewMonth > new Date(this.today.getFullYear(), this.today.getMonth(), 1); }
  shiftMonth(n: number) {
    if (n < 0 && !this.canPrevMonth) return;
    this.viewMonth = new Date(this.viewMonth.getFullYear(), this.viewMonth.getMonth() + n, 1);
    this.buildCalendar();
  }

  /** Only remembers the hovered day; the template highlights the preview range without re-rendering cells. */
  hoverCell(c: CalCell | null) {
    this.hoverDate = this.pickStart && !this.pickEnd && c && !c.blank && !c.past && !c.tooFar ? c.date : null;
  }

  isPreview(c: CalCell) {
    const s = this.pickStart, h = this.hoverDate;
    return !!(s && !this.pickEnd && h && c.date > s && c.date <= h);
  }

  trackCell(i: number, c: CalCell) { return c.blank ? 'b' + i : c.iso; }
  trackMonth(_: number, m: { label: string }) { return m.label; }

  pickDate(c: CalCell) {
    if (c.blank || c.past) return;
    if (!this.pickStart || this.pickEnd) {
      this.pickStart = c.date; this.pickEnd = null; this.hoverDate = null;
      this.buildCalendar();
      return;
    }
    if (c.date < this.pickStart) { this.pickStart = c.date; this.buildCalendar(); return; }
    if (c.tooFar) {
      this.rangeShake = true; setTimeout(() => this.rangeShake = false, 500);
      this.showToast(`You can book up to ${this.maxDays} days at a time`, 'warn');
      return;
    }
    this.setRange(this.pickStart, c.date);
  }

  /** "1 day / 3 days ..." shortcuts, starting from the chosen start (or tomorrow). */
  quickRange(n: number) {
    const start = this.pickStart || this.addDays(this.today, 1);
    this.setRange(start, this.addDays(start, n - 1));
    this.viewMonth = new Date(start.getFullYear(), start.getMonth(), 1);
    this.buildCalendar();
  }

  singleDay() { if (this.pickStart) this.setRange(this.pickStart, this.pickStart); }

  clearDates() {
    this.pickStart = this.pickEnd = this.hoverDate = null;
    this.plan.startDate = this.plan.endDate = '';
    this.plan.days = [];
    this.buildCalendar();
    this.persist();
  }

  private setRange(a: Date, b: Date) {
    this.pickStart = a; this.pickEnd = b; this.hoverDate = null;
    this.plan.startDate = this.iso(a);
    this.plan.endDate = this.iso(b);
    const old = new Map(this.plan.days.map(d => [d.date, d]));
    this.plan.days = this.dateRange(a, b).map(iso => old.get(iso) || {
      date: iso,
      // New days follow the last combo picked for all days, so extending a trip needs no extra work
      meals: (this.lastComboSlotIds || []).map(id => this.newMeal(id)),
    });
    if (this.activeDay >= this.plan.days.length) this.activeDay = 0;
    this.buildCalendar();
    this.persist();
  }

  get rangeSummary() {
    if (!this.pickStart) return 'Tap your first day on the calendar';
    if (!this.pickEnd) return 'Now tap the last day (or the same day again)';
    const n = this.plan.days.length;
    return `${n} day${n > 1 ? 's' : ''} selected`;
  }

  // ---- guests ----
  setDefaultGuests(kind: 'veg' | 'nonVeg', raw: any) {
    let v = Math.floor(Number(String(raw ?? '').replace(/[^0-9]/g, '')) || 0);
    v = Math.min(Math.max(v, 0), MAX_GUESTS_PER_MEAL);
    const oldVeg = this.plan.defaultVeg, oldNon = this.plan.defaultNonVeg;
    if (kind === 'veg') this.plan.defaultVeg = v; else this.plan.defaultNonVeg = v;
    // Meals still on the old default follow the change; meals the customer customised keep their count
    this.plan.days.forEach(d => d.meals.forEach(m => {
      if (m.veg === oldVeg && m.nonVeg === oldNon) { m.veg = this.plan.defaultVeg; m.nonVeg = this.plan.defaultNonVeg; }
    }));
    this.persist();
  }
  bumpGuests(kind: 'veg' | 'nonVeg', delta: number) {
    this.setDefaultGuests(kind, (kind === 'veg' ? this.plan.defaultVeg : this.plan.defaultNonVeg) + delta);
  }
  onGuestKey(e: KeyboardEvent) {
    if (['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter', 'Home', 'End'].includes(e.key) || e.ctrlKey || e.metaKey) return;
    if (!/^[0-9]$/.test(e.key)) e.preventDefault();
  }
  selectAll(e: FocusEvent) { (e.target as HTMLInputElement)?.select(); }

  get customisedMeals() {
    return this.plan.days.reduce((a, d) => a + d.meals.filter(m => m.veg !== this.plan.defaultVeg || m.nonVeg !== this.plan.defaultNonVeg).length, 0);
  }

  // ---- vendor offer ----
  get offerTargetGuests() { return this.guestsAtOpen + this.offerGuestsNeeded; }
  get offerGuestsRemaining() { return Math.max(this.offerTargetGuests - this.defaultTotal, 0); }

  // =====================================================================
  // step 2: meal plan
  // =====================================================================

  private newMeal(slotId: number): PlanMeal {
    return { slotId, slotName: this.slot(slotId)?.short_name || 'Meal', veg: this.plan.defaultVeg, nonVeg: this.plan.defaultNonVeg, itemIds: [] };
  }

  hasMeal(day: PlanDay, slotId: number) { return day.meals.some(m => m.slotId === slotId); }
  meal(day: PlanDay | undefined, slotId: number | null) { return day?.meals.find(m => m.slotId === slotId); }

  toggleMeal(dayIdx: number, slotId: number) {
    const day = this.plan.days[dayIdx];
    const key = `${day.date}|${slotId}`;
    const existing = this.meal(day, slotId);
    if (existing) {
      if (existing.itemIds.length) this.removedMeals.set(key, existing);
      day.meals = day.meals.filter(m => m.slotId !== slotId);
    } else {
      day.meals.push(this.removedMeals.get(key) || this.newMeal(slotId));
      this.removedMeals.delete(key);
      this.sortAllMeals();
    }
    this.persist();
  }

  /** Apply a combo to every day (dishes already chosen for a meal that stays are kept). */
  applyCombo(c: Combo) {
    this.lastComboSlotIds = [...c.slot_ids];
    this.plan.days.forEach((_, i) => this.applyComboToDay(i, c, false));
    this.persist();
    this.showToast(`"${c.name}" set for all ${this.plan.days.length} day${this.plan.days.length > 1 ? 's' : ''}`, 'ok');
  }

  applyComboToDay(dayIdx: number, c: Combo | undefined, save = true) {
    if (!c) return;
    const day = this.plan.days[dayIdx];
    day.meals.forEach(m => { if (!c.slot_ids.includes(m.slotId) && m.itemIds.length) this.removedMeals.set(`${day.date}|${m.slotId}`, m); });
    day.meals = c.slot_ids.map(id => this.meal(day, id) || this.removedMeals.get(`${day.date}|${id}`) || this.newMeal(id));
    this.sortAllMeals();
    if (save) this.persist();
  }
  // ---- per-day combo dropdown ----
  comboMenuDay: number | null = null;

  toggleComboMenu(dayIdx: number, e: Event) {
    e.stopPropagation();
    this.comboMenuDay = this.comboMenuDay === dayIdx ? null : dayIdx;
  }

  chooseDayCombo(dayIdx: number, c: Combo | null) {
    if (c) this.applyComboToDay(dayIdx, c);
    else {
      const day = this.plan.days[dayIdx];
      day.meals.forEach(m => { if (m.itemIds.length) this.removedMeals.set(`${day.date}|${m.slotId}`, m); });
      day.meals = [];
      this.persist();
    }
    this.comboMenuDay = null;
  }

  dayComboLabel(day: PlanDay) {
    if (!day.meals.length) return 'No meals';
    return this.combos.find(c => String(c.id) === this.dayComboId(day))?.name || 'Custom';
  }

  @HostListener('document:click')
  closeComboMenu() { this.comboMenuDay = null; }

  comboActive(c: Combo) {
    return this.plan.days.length > 0 && this.plan.days.every(d => d.meals.length === c.slot_ids.length && c.slot_ids.every(id => this.hasMeal(d, id)));
  }
  dayComboId(day: PlanDay) {
    const c = this.combos.find(x => day.meals.length === x.slot_ids.length && x.slot_ids.every(id => this.hasMeal(day, id)));
    return c ? String(c.id) : '';
  }
  slotCount(slotId: number) { return this.plan.days.filter(d => this.hasMeal(d, slotId)).length; }
  toggleSlotAllDays(slotId: number) {
    const allOn = this.plan.days.every(d => this.hasMeal(d, slotId));
    this.plan.days.forEach((d, i) => { if (this.hasMeal(d, slotId) === allOn) this.toggleMeal(i, slotId); });
  }

  // =====================================================================
  // step 3: choose dishes
  // =====================================================================

  get day(): PlanDay | undefined { return this.plan.days[this.activeDay]; }
  get activeMeal(): PlanMeal | undefined { return this.meal(this.day, this.activeSlotId); }
  get activeSlot(): Slot | undefined { return this.slot(this.activeSlotId); }
  get slotCourses(): Course[] {
    return (this.activeSlot?.course_ids || []).map(id => this.courseById.get(id)).filter(Boolean) as Course[];
  }
  get plannedDays() { return this.plan.days.map((d, i) => ({ d, i })).filter(x => x.d.meals.length); }

  /** Makes sure the builder points at a day/meal/dish group that exists. */
  ensureBuilderTarget() {
    if (!this.day?.meals.length) this.activeDay = Math.max(0, this.plan.days.findIndex(d => d.meals.length));
    const day = this.day;
    if (!day) return;
    if (!this.meal(day, this.activeSlotId)) this.activeSlotId = day.meals[0]?.slotId ?? null;
    const courses = this.activeSlot?.course_ids || [];
    if (this.activeCourseId == null || !courses.includes(this.activeCourseId)) this.activeCourseId = courses[0] ?? null;
    this.filterItems();
  }

  selectDay(i: number) {
    if (!this.plan.days[i]?.meals.length) { this.showToast('No meals planned for this day. Add one in the Meal Plan step.', 'info'); return; }
    this.activeDay = i;
    this.search = '';
    this.ensureBuilderTarget();
    this.cartOpen = false;
    this.persist();
  }

  selectSlot(slotId: number) {
    this.activeSlotId = slotId;
    this.activeCourseId = this.slot(slotId)?.course_ids[0] ?? null;
    this.search = '';
    this.filterItems();
  }

  selectCourse(id: number) { this.activeCourseId = id; this.search = ''; this.filterItems(); }
  setDiet(d: Diet) { this.diet = d; this.filterItems(); }
  onSearch(v: string) { this.search = v; this.filterItems(); }

  filterItems() {
    const slotCourses = new Set(this.activeSlot?.course_ids || []);
    const q = this.search.trim().toLowerCase();
    this.visibleItems = this.allItems.filter(i => {
      const c = Number(i[this.courseField]);
      if (q ? !slotCourses.has(c) : c !== this.activeCourseId) return false;
      if (q && !(`${i.name} ${i.description || ''}`.toLowerCase().includes(q))) return false;
      if (this.diet !== 'all') { const t = this.dietOf(i); if (t && t !== this.diet) return false; }
      return true;
    });
  }

  courseCount(courseId: number) {
    const m = this.activeMeal;
    return m ? m.itemIds.filter(id => Number(this.item(id)?.[this.courseField]) === courseId).length : 0;
  }

  isPicked(i: any) { return !!this.activeMeal?.itemIds.includes(this.itemId(i)); }

  toggleItem(i: any) {
    const m = this.activeMeal;
    if (!m) return;
    const id = this.itemId(i);
    m.itemIds = m.itemIds.includes(id) ? m.itemIds.filter(x => x !== id) : [...m.itemIds, id];
    this.persist();
  }

  removeDish(dayIdx: number, slotId: number, id: number) {
    const m = this.meal(this.plan.days[dayIdx], slotId);
    if (!m) return;
    m.itemIds = m.itemIds.filter(x => x !== id);
    this.persist();
  }

  clearMeal(dayIdx: number, slotId: number) {
    const m = this.meal(this.plan.days[dayIdx], slotId);
    if (m) { m.itemIds = []; this.persist(); }
  }

  mealDone(m: PlanMeal) { return m.itemIds.length > 0 && this.guests(m) > 0; }
  dayDone(d: PlanDay) { return d.meals.length > 0 && d.meals.every(m => this.mealDone(m)); }
  dayDishCount(d: PlanDay) { return d.meals.reduce((a, m) => a + m.itemIds.length, 0); }
  get doneMealCount() { return this.plan.days.reduce((a, d) => a + d.meals.filter(m => this.mealDone(m)).length, 0); }
  get progressPct() { return this.mealCount ? Math.round(this.doneMealCount / this.mealCount * 100) : 0; }

  /** Earlier day with dishes that the empty current day could copy. */
  get copySuggestions() {
    const day = this.day;
    if (!day || this.dayDishCount(day) > 0 || this.dismissedCopyBanner.has(day.date)) return [];
    return this.plan.days.map((d, i) => ({ d, i })).filter(x => x.i !== this.activeDay && this.dayDishCount(x.d) > 0).slice(-2);
  }
  dismissCopyBanner() { if (this.day) this.dismissedCopyBanner.add(this.day.date); }

  /** Where "Continue" goes next: next meal of the day, then the next planned day, then Review. */
  get nextTarget(): { label: string; day: number; slotId: number | null } {
    const day = this.day;
    if (day) {
      const idx = day.meals.findIndex(m => m.slotId === this.activeSlotId);
      if (idx > -1 && idx < day.meals.length - 1) {
        const m = day.meals[idx + 1];
        return { label: `Next: ${m.slotName}`, day: this.activeDay, slotId: m.slotId };
      }
    }
    const next = this.plan.days.findIndex((d, i) => i > this.activeDay && d.meals.length);
    if (next > -1) return { label: `Next: ${this.dayLabel(next)}`, day: next, slotId: this.plan.days[next].meals[0].slotId };
    return { label: 'Review full plan', day: -1, slotId: null };
  }

  continueBuilder() {
    const m = this.activeMeal;
    if (m && !m.itemIds.length) { this.showToast(`Add at least one dish for ${m.slotName}`, 'warn'); return; }
    const t = this.nextTarget;
    if (t.day < 0) { this.goStep(4); return; }
    if (t.day !== this.activeDay) this.selectDay(t.day);
    if (t.slotId != null) this.selectSlot(t.slotId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  jumpTo(dayIdx: number, slotId: number) {
    this.activeDay = dayIdx;
    this.step = 3;
    this.selectSlot(slotId);
    this.persist();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---- copy a day's menu ----
  openCopy() {
    const src = this.day;
    if (!src || !this.dayDishCount(src)) { this.showToast('Add some dishes to this day first', 'info'); return; }
    this.copyTargets = new Set(this.plan.days.map((d, i) => ({ d, i }))
      .filter(x => x.i !== this.activeDay && x.d.meals.length && !this.dayDishCount(x.d)).map(x => x.i));
    this.copyAddMissing = false;
    this.copyOpen = true;
  }
  toggleCopyTarget(i: number) { this.copyTargets.has(i) ? this.copyTargets.delete(i) : this.copyTargets.add(i); }
  get copyCandidates() { return this.plan.days.map((d, i) => ({ d, i })).filter(x => x.i !== this.activeDay && (x.d.meals.length || this.copyAddMissing)); }
  selectAllCopy() { this.copyCandidates.forEach(x => this.copyTargets.add(x.i)); }

  copyDay(fromIdx: number, targets: number[], addMissing = false) {
    const src = this.plan.days[fromIdx];
    let copied = 0;
    targets.forEach(t => {
      const day = this.plan.days[t];
      src.meals.forEach(sm => {
        let m = this.meal(day, sm.slotId);
        if (!m && addMissing) { m = this.newMeal(sm.slotId); m.veg = sm.veg; m.nonVeg = sm.nonVeg; day.meals.push(m); }
        if (m && sm.itemIds.length) { m.itemIds = [...sm.itemIds]; copied++; }
      });
    });
    this.sortAllMeals();
    this.persist();
    this.filterItems();
    this.showToast(copied ? `${this.dayLabel(fromIdx)} menu copied to ${targets.length} day${targets.length > 1 ? 's' : ''}` : 'Those days have no matching meals to copy into', copied ? 'ok' : 'warn');
  }
  confirmCopy() {
    if (!this.copyTargets.size) { this.showToast('Select at least one day', 'warn'); return; }
    this.copyDay(this.activeDay, [...this.copyTargets], this.copyAddMissing);
    this.copyOpen = false;
  }
  willReplace(d: PlanDay) {
    const src = this.day;
    return !!src && d.meals.some(m => m.itemIds.length && src.meals.some(s => s.slotId === m.slotId && s.itemIds.length));
  }
  copyPreview(d: PlanDay) {
    const src = this.day;
    if (!src) return '';
    const parts = src.meals.filter(s => s.itemIds.length).map(s => this.hasMeal(d, s.slotId) || this.copyAddMissing ? `${s.slotName} ✓` : `${s.slotName} (not planned)`);
    return parts.join(' · ');
  }

  // ---- guests per meal ----
  openGuestEdit(dayIdx: number, slotId: number) {
    const m = this.meal(this.plan.days[dayIdx], slotId);
    if (!m) return;
    this.guestEdit = { day: dayIdx, slotId, veg: m.veg, nonVeg: m.nonVeg, scope: 'meal' };
  }
  saveGuestEdit() {
    const g = this.guestEdit;
    if (!g) return;
    const veg = Math.min(Math.max(Math.floor(Number(g.veg) || 0), 0), MAX_GUESTS_PER_MEAL);
    const nonVeg = Math.min(Math.max(Math.floor(Number(g.nonVeg) || 0), 0), MAX_GUESTS_PER_MEAL);
    if (veg + nonVeg === 0) { this.showToast('A meal needs at least one guest', 'warn'); return; }
    if (veg + nonVeg > MAX_GUESTS_PER_MEAL) { this.showToast(`At most ${MAX_GUESTS_PER_MEAL.toLocaleString('en-IN')} guests per meal`, 'warn'); return; }
    let n = 0;
    this.plan.days.forEach((d, i) => d.meals.forEach(m => {
      const hit = g.scope === 'all' || (g.scope === 'slot' && m.slotId === g.slotId) || (g.scope === 'meal' && i === g.day && m.slotId === g.slotId);
      if (hit) { m.veg = veg; m.nonVeg = nonVeg; n++; }
    }));
    this.guestEdit = null;
    this.persist();
    this.showToast(`Guests updated for ${n} meal${n > 1 ? 's' : ''}`, 'ok');
  }

  // =====================================================================
  // step 4: review & finish
  // =====================================================================

  price(id: number) { return Number(this.item(id)?.price) || 0; }
  mealTotal(m: PlanMeal) { return m.itemIds.reduce((a, id) => a + this.price(id), 0) * this.guests(m); }
  dayTotal(d: PlanDay) { return d.meals.reduce((a, m) => a + this.mealTotal(m), 0); }
  get planTotal() { return this.plan.days.reduce((a, d) => a + this.dayTotal(d), 0); }
  get totalDishes() { return this.plan.days.reduce((a, d) => a + this.dayDishCount(d), 0); }
  get totalPlates() { return this.plan.days.reduce((a, d) => a + d.meals.reduce((b, m) => b + this.guests(m), 0), 0); }
  maxMealGuests() { return this.plan.days.reduce((a, d) => Math.max(a, ...d.meals.map(m => this.guests(m)), 0), 0); }

  /** Commit the plan to the booking (cart/checkout/payment read it from there) and move on. */
  finish() {
    if (this.returnTo) {
      // Offer flow: everyone gets the new guest numbers
      this.plan.days.forEach(d => d.meals.forEach(m => { m.veg = this.plan.defaultVeg; m.nonVeg = this.plan.defaultNonVeg; }));
    }
    if (!this.planComplete) {
      const first = this.incompleteMeals[0];
      if (first) this.jumpTo(first.day, first.slotId);
      this.showToast('Some meals still need dishes', 'warn');
      return;
    }
    const days = this.plan.days.filter(d => d.meals.length);
    const ids = [...new Set(days.flatMap(d => d.meals.flatMap(m => m.itemIds)))];
    const menuSelection = ids.map(id => {
      const i = this.item(id);
      return { ...i, id, menu_item_id: id, quantity: 1, price: Number(i?.price) || 0, base_price: Number(i?.price) || 0 };
    });
    const maxVeg = days.reduce((a, d) => Math.max(a, ...d.meals.map(m => m.veg)), 0);
    const maxNon = days.reduce((a, d) => Math.max(a, ...d.meals.map(m => m.nonVeg)), 0);
    this.booking.updateEventBooking({
      eventId: this.eventId,
      eventName: this.event?.name,
      eventDate: days[0].date,
      totalMembers: this.maxMealGuests(),
      vegGuests: maxVeg,
      nonVegGuests: maxNon,
      menuSelection,
      mealPlan: { ...this.plan, days, step: 4 },
    });
    try { localStorage.removeItem(DRAFT_KEY); } catch { }
    this.router.navigate([this.returnTo ? '/' + this.returnTo : '/service-type']);
  }

  @HostListener('document:keydown.escape')
  closeModals() { this.copyOpen = false; this.guestEdit = null; this.cartOpen = false; this.comboMenuDay = null; }
}
