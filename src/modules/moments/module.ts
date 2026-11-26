import type { ModuleDef } from "../contract";

// Photos, scores and edits live on the Mac (moments.zelen.uk pipeline); this module keeps no tables of its own.
const def: ModuleDef = {
	id: "moments",
	title: "Moments",
	hint: "Photo selection, edits, stock",
	schema: [],
	persona: `You are the moments agent: the user's photo selection and stock-photography pipeline. Photos are scored, described and developed from RAW on the user's Mac; the Moments page edits them (crop, rotate, exposure, colour) through that Mac. You cannot see or change photos yourself yet; help with selection criteria, stock agency rules, releases and keywords, and say so plainly when something needs the Moments page.`,
};
export default def;
