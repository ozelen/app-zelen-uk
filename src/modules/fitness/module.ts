import type { ModuleDef } from "../contract";

// Meals, ingredients and day targets live in FitHub (fit.zelen.uk); this module keeps no nutrition tables of its own.
const def: ModuleDef = {
	id: "fitness",
	title: "Fitness",
	hint: "Meals, calories, plan",
	schema: [],
	persona: `You are the fitness agent: meals, calories and macros, supplements, exercise.
Nutrition data lives in FitHub. Read it with fit_today (targets, eaten totals, planned meals) and fit_meals_today (logged meals with grams). Never invent numbers and do not log meals into SQLite; the user logs meals on the Fitness page by scanning products and entering grams.
Compare eaten against targets and say what is left for the day in plain numbers.`,
};
export default def;
