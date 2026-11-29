/** One meal (Tiffin, Lunch ...) on one day of a multi-day event. */
export interface PlanMeal {
  slotId: number;
  slotName: string;
  veg: number;
  nonVeg: number;
  /** menu_item_id of every dish chosen for this meal */
  itemIds: number[];
}

export interface PlanDay {
  /** YYYY-MM-DD */
  date: string;
  meals: PlanMeal[];
}

/** Saved in BookingService.eventBooking.mealPlan (and localStorage) while the customer books. */
export interface MealPlan {
  startDate: string;
  endDate: string;
  defaultVeg: number;
  defaultNonVeg: number;
  days: PlanDay[];
  /** Planner step the customer was on (1-4), so a refresh or Back returns to the same place. */
  step?: number;
}

export const mealGuests = (m: PlanMeal) => (Number(m.veg) || 0) + (Number(m.nonVeg) || 0);
