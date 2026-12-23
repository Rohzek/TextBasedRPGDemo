import type { CharacterSnapshot } from "../game/CharacterSnapshot.js";
/** Which drawn gear the paper figure wears (from equipped items). */
export interface FigureGear {
	sword: boolean;
	shield: boolean;
	helm: boolean;
	chest: boolean;
	boots: boolean;
}

export function figureGear(snapshot: CharacterSnapshot): FigureGear {
	const worn = new Set(
		snapshot.equipped.armor
			.map((item) => item.slot)
			.filter((slot): slot is string => slot !== null),
	);
	return {
		sword: snapshot.equipped.mainHand?.kind === "weapon",
		shield: snapshot.equipped.offHand?.kind === "shield",
		helm: worn.has("HEAD"),
		chest: worn.has("CHEST"),
		boots: worn.has("FEET"),
	};
}

/**
 * The paper cut-out figure's look (web only): gender presentation,
 * class outfit/motif, and race traits, drawn as layered hand-stroke
 * SVG inside the dashed cut line. Pure mapping + string building so
 * tests can pin every variant; no snapshot text is interpolated
 * (only fixed path data chosen by the variant), so the markup is
 * safe to assign via innerHTML.
 *
 * Gender shows through hairstyle (long / short / asymmetric
 * mid-length) plus a subtle paper-doll silhouette: female figures
 * get slightly narrower shoulders, a defined waist, and gently
 * wider hips; male figures broader shoulders and a straighter
 * waist; non-binary and unspecified sit in between. Tasteful and
 * cute, never sexualized, and it composes with the race build
 * scaling (small halfling/gnome, broad dwarf/half-orc). Dragonborn have no hair, so the same idea
 * becomes frill length. Equipped helm/chest/boots/shield and the
 * main-hand weapon type draw over the class outfit.
 */

export type HairStyle = "long" | "short" | "mid";
export type BuildKind = "normal" | "small" | "broad";
export type SilhouetteKind = "female" | "male" | "neutral";

/** Half-widths (from center x=80) shaping the torso silhouette. */
export interface SilhouetteDims {
	shoulder: number;
	waist: number;
	hip: number;
}

export const SILHOUETTES: Record<SilhouetteKind, SilhouetteDims> = {
	female: { shoulder: 14.5, waist: 10.5, hip: 20.5 },
	male: { shoulder: 19.5, waist: 17.5, hip: 18 },
	neutral: { shoulder: 17, waist: 14.5, hip: 19 },
};

export interface FigureVariant {
	hair: HairStyle;
	/** Normalized race key, e.g. "half-elf"; "" when unknown. */
	race: string;
	/** Normalized class key, e.g. "paladin"; "" when unknown. */
	className: string;
	build: BuildKind;
	silhouette: SilhouetteKind;
	dims: SilhouetteDims;
	/** Main-hand drawing: sword/dagger/axe/mace/bow/staff/none. */
	weapon: string;
	shield: boolean;
	helm: boolean;
	chest: boolean;
	boots: boolean;
}

const CLASSES = new Set([
	"barbarian", "bard", "cleric", "druid", "fighter", "monk",
	"paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard",
]);

const RACES = new Set([
	"dragonborn", "dwarf", "elf", "gnome", "half-elf", "halfling",
	"half-orc", "human", "tiefling",
]);

export function figureVariant(snapshot: CharacterSnapshot): FigureVariant {
	const gender = snapshot.gender.trim().toLowerCase();
	const hair: HairStyle =
		gender === "female" ? "long" : gender === "male" ? "short" : "mid";
	const silhouette: SilhouetteKind =
		gender === "female" ? "female" : gender === "male" ? "male" : "neutral";
	const raceRaw = (snapshot.race ?? "").trim().toLowerCase();
	const race = RACES.has(raceRaw) ? raceRaw : "";
	const classRaw = snapshot.className.trim().toLowerCase();
	const className = CLASSES.has(classRaw) ? classRaw : "";
	const gear = figureGear(snapshot);
	const weaponName = (snapshot.equipped.mainHand?.name ?? "").toLowerCase();
	let weapon = "none";
	if (gear.sword) {
		weapon = /bow|crossbow/.test(weaponName) ? "bow"
			: /dagger|knife/.test(weaponName) ? "dagger"
			: /axe/.test(weaponName) ? "axe"
			: /mace|hammer|club|flail/.test(weaponName) ? "mace"
			: /staff|wand|spear|quarterstaff/.test(weaponName) ? "staff"
			: /sling/.test(weaponName) ? "sling"
			: "sword";
	}
	return {
		hair,
		race,
		className,
		build: race === "halfling" || race === "gnome" ? "small"
			: race === "dwarf" || race === "half-orc" ? "broad"
			: "normal",
		silhouette,
		dims: SILHOUETTES[silhouette],
		weapon,
		shield: gear.shield,
		helm: gear.helm,
		chest: gear.chest,
		boots: gear.boots,
	};
}

// -- SVG layers (viewBox 0 0 160 220, figure centered x=80) -----------

function skinClass(race: string): string {
	return race === "half-orc" ? "fig-skin fig-skin-orc"
		: race === "tiefling" ? "fig-skin fig-skin-tiefling"
		: race === "dragonborn" ? "fig-skin fig-skin-dragon"
		: "fig-skin";
}

/** Behind everything: tail, cloak, bow on back, long hair. */
function backLayer(v: FigureVariant): string {
	let s = "";
	if (v.race === "tiefling" || v.race === "dragonborn") {
		s += '<path class="fig-line fig-tail" d="M94 128 C118 138 128 158 118 178 C114 186 104 188 100 182"/>';
	}
	if (["rogue", "ranger", "warlock", "druid"].includes(v.className)) {
		s += '<path class="fig-cloak" d="M58 60 C46 96 44 140 50 178 C66 186 94 186 110 178 C116 140 114 96 102 60 C88 52 72 52 58 60 Z"/>';
	}
	if (v.className === "ranger" && v.weapon !== "bow") {
		s += '<path class="fig-line" d="M52 58 C38 92 38 128 54 162"/><path class="fig-line fig-thin" d="M52 58 L54 162"/>';
	}
	if (v.race !== "dragonborn" && v.hair === "long") {
		s += '<path class="fig-hair" d="M60 34 C52 66 54 102 60 128 C66 118 64 96 65 78 L95 78 C96 96 94 118 100 128 C106 102 108 66 100 34 C88 22 72 22 60 34 Z"/>';
	} else if (v.race !== "dragonborn" && v.hair === "mid") {
		s += '<path class="fig-hair" d="M61 34 C56 58 57 82 62 100 C66 90 65 72 66 60 L94 60 C95 72 95 84 98 92 C103 72 103 50 99 34 C88 22 72 22 61 34 Z"/>';
	}
	return s;
}

function earsAndHorns(v: FigureVariant): string {
	const skin = skinClass(v.race);
	if (v.race === "elf") {
		return `<path class="${skin}" d="M64 40 L46 30 L60 50 Z"/><path class="${skin}" d="M96 40 L114 30 L100 50 Z"/>`;
	}
	if (v.race === "half-elf" || v.race === "gnome") {
		return `<path class="${skin}" d="M64 42 L52 36 L61 52 Z"/><path class="${skin}" d="M96 42 L108 36 L99 52 Z"/>`;
	}
	if (v.race === "tiefling") {
		return '<path class="fig-horn" d="M66 28 C58 16 58 8 64 2 C68 10 70 18 72 26 Z"/><path class="fig-horn" d="M94 28 C102 16 102 8 96 2 C92 10 90 18 88 26 Z"/>';
	}
	if (v.race === "dragonborn") {
		// Frill length carries the hairstyle idea: long fins, short
		// crest, or in between.
		const reach = v.hair === "long" ? 118 : v.hair === "mid" ? 108 : 100;
		const drop = v.hair === "long" ? 84 : v.hair === "mid" ? 68 : 54;
		return `<path class="fig-frill" d="M64 30 L${160 - reach} ${drop} L66 58 Z"/><path class="fig-frill" d="M96 30 L${reach} ${drop} L94 58 Z"/>`;
	}
	return "";
}

function headLayer(v: FigureVariant): string {
	const skin = skinClass(v.race);
	let s = earsAndHorns(v);
	if (v.race === "dragonborn") {
		s += `<path class="${skin}" d="M64 30 C70 20 90 20 96 30 L98 46 C98 54 92 58 86 60 L86 66 C80 69 74 66 74 60 L68 58 C62 54 62 40 64 30 Z"/>`;
		s += '<circle class="fig-eye" cx="72" cy="40" r="1.8"/><circle class="fig-eye" cx="89" cy="40" r="1.8"/>';
		s += '<circle class="fig-eye" cx="77" cy="62" r="1.1"/><circle class="fig-eye" cx="84" cy="62" r="1.1"/>';
		s += '<path class="fig-line fig-thin" d="M70 52 C76 55 86 55 92 52"/>';
		return s;
	}
	s += `<circle class="${skin}" cx="80" cy="42" r="17"/>`;
	// Hair front.
	if (v.race === "halfling") {
		s += '<path class="fig-hair" d="M62 40 C60 26 70 20 76 24 C74 18 84 16 87 22 C95 18 100 28 98 40 C93 32 88 30 84 33 C80 29 74 30 71 34 C67 31 64 35 62 40 Z"/>';
	} else if (v.hair === "short") {
		s += '<path class="fig-hair" d="M63 40 C62 24 74 18 81 19 C94 20 99 29 97 42 C92 33 86 30 79 31 C71 32 66 35 63 40 Z"/>';
	} else if (v.hair === "long") {
		s += '<path class="fig-hair" d="M62 44 C60 24 72 16 80 16 C90 16 100 25 98 44 C94 34 90 30 85 31 C88 26 84 23 80 24 C74 25 66 32 62 44 Z"/>';
	} else {
		// Asymmetric bob: longer sweep on one side.
		s += '<path class="fig-hair" d="M62 46 C60 24 72 16 81 17 C93 18 99 28 97 40 C90 30 82 28 75 31 C68 34 64 39 62 46 Z"/><path class="fig-hair" d="M62 44 L60 66 C64 62 66 54 66 46 Z"/>';
	}
	s += '<circle class="fig-eye" cx="74" cy="43" r="1.6"/><circle class="fig-eye" cx="87" cy="43" r="1.6"/>';
	if (v.race === "dwarf") {
		s += '<path class="fig-hair" d="M64 48 C66 66 72 78 80 84 C88 78 94 66 96 48 C90 56 86 54 84 50 C82 55 78 55 76 50 C74 54 70 56 64 48 Z"/>';
		s += '<path class="fig-line fig-thin" d="M76 62 L77 76 M84 62 L83 76"/>';
	} else if (v.race === "half-orc") {
		s += '<path class="fig-line" d="M74 53 C78 55 83 55 87 53"/>';
		s += '<path class="fig-tusk" d="M72 54 L70 46 L76 52 Z"/><path class="fig-tusk" d="M88 54 L90 46 L84 52 Z"/>';
	} else {
		s += '<path class="fig-line" d="M75 52 C78 54 83 54 86 52"/>';
	}
	if (v.race === "gnome") {
		s += '<circle class="fig-line fig-thin" cx="73" cy="43" r="5"/><circle class="fig-line fig-thin" cx="88" cy="43" r="5"/><path class="fig-line fig-thin" d="M78 43 L83 43"/>';
	}
	return s;
}

/** Class headgear, drawn over hair; equipped helm draws over this. */
function classHat(v: FigureVariant): string {
	switch (v.className) {
		case "wizard":
			return '<path class="fig-accent" d="M58 34 C70 28 92 28 102 34 C96 20 88 6 78 0 C76 12 66 24 58 34 Z"/><path class="fig-line fig-thin" d="M66 30 C76 26 88 26 96 30"/>';
		case "rogue":
		case "ranger":
			return '<path class="fig-cloak" d="M60 48 C56 26 68 14 80 14 C93 14 104 27 100 48 C94 34 88 28 80 28 C72 28 66 34 60 48 Z"/>';
		case "druid":
			return '<path class="fig-line" d="M64 30 C58 20 54 14 48 10 M64 30 C62 22 62 16 64 10 M96 30 C102 20 106 14 112 10 M96 30 C98 22 98 16 96 10"/><path class="fig-leaf" d="M62 32 C70 26 90 26 98 32 C90 36 70 36 62 32 Z"/>';
		case "bard":
			return '<path class="fig-accent" d="M62 32 C70 22 90 22 98 32 C88 28 72 28 62 32 Z"/><path class="fig-feather" d="M96 28 C104 18 110 14 116 12 C112 20 106 26 98 30 Z"/>';
		case "warlock":
			return '<path class="fig-dark" d="M62 34 C70 26 90 26 98 34 L94 26 L86 32 L80 24 L74 32 L66 26 Z"/>';
		default:
			return "";
	}
}

/** Torso outline following the silhouette dims (shoulders y=62,
 * waist y=88, hips/hem y=108). */
function torsoPath(v: FigureVariant, hemY = 108): string {
	const { shoulder, waist, hip } = v.dims;
	const sl = 80 - shoulder, sr = 80 + shoulder;
	const wl = 80 - waist, wr = 80 + waist;
	const hl = 80 - hip, hr = 80 + hip;
	return `M${sl} 62 C72 58 89 58 ${sr} 62 C${sr + 1} 72 ${wr + 2} 80 ${wr} 88 C${wr + 3} 96 ${hr} 102 ${hr} ${hemY} C88 ${hemY + 5} 73 ${hemY + 5} ${hl} ${hemY} C${hl} 102 ${wl - 3} 96 ${wl} 88 C${wl - 2} 80 ${sl - 1} 72 ${sl} 62 Z`;
}

/** Torso outfit + class motif, under/over armor as noted. */
function torsoLayer(v: FigureVariant): string {
	const cloth = v.chest ? "fig-gear" : "fig-cloth";
	let s = `<path class="${cloth}" d="${torsoPath(v)}"/>`;
	switch (v.className) {
		case "barbarian":
			s += '<path class="fig-fur" d="M62 64 C70 54 90 54 98 64 C92 70 86 66 80 70 C74 66 68 70 62 64 Z"/>';
			s += '<path class="fig-line" d="M66 70 L96 104"/><path class="fig-line fig-thin" d="M66 76 L92 104"/>';
			break;
		case "fighter":
			const sl = 80 - v.dims.shoulder, sr = 80 + v.dims.shoulder;
			s += `<path class="fig-gear" d="M${sl - 6} 62 C${sl} 56 ${sl + 6} 56 ${sl + 8} 62 C${sl + 4} 68 ${sl - 4} 68 ${sl - 6} 62 Z"/><path class="fig-gear" d="M${sr + 6} 62 C${sr} 56 ${sr - 6} 56 ${sr - 8} 62 C${sr - 4} 68 ${sr + 4} 68 ${sr + 6} 62 Z"/>`;
			s += '<path class="fig-line fig-thin" d="M80 64 L80 106 M66 84 C74 88 86 88 94 84"/>';
			break;
		case "paladin":
			s += '<path class="fig-tabard" d="M72 60 L88 60 L90 116 L80 122 L70 116 Z"/>';
			s += '<circle class="fig-gold" cx="80" cy="80" r="6"/><path class="fig-gold-line" d="M80 70 L80 90 M70 80 L90 80"/>';
			break;
		case "cleric":
			s += '<path class="fig-line fig-thin" d="M70 62 C74 72 86 72 90 62"/>';
			s += '<circle class="fig-gold" cx="80" cy="78" r="5"/><path class="fig-gold-line" d="M80 70 L80 86 M74 78 L86 78"/>';
			s += '<path class="fig-line fig-thin" d="M64 100 C74 105 86 105 96 100"/>';
			break;
		case "monk":
			s += `<path class="fig-sash" d="M${80 - v.dims.shoulder} 66 L${80 + v.dims.waist + 4} 96 L${80 + v.dims.waist} 104 L${78 - v.dims.shoulder} 76 Z"/>`;
			s += '<circle class="fig-line fig-thin" cx="74" cy="88" r="2"/><circle class="fig-line fig-thin" cx="80" cy="92" r="2"/><circle class="fig-line fig-thin" cx="86" cy="96" r="2"/>';
			break;
		case "wizard":
			s += `<path class="fig-accent fig-robe" d="${torsoPath(v, 118)}"/>`;
			s += '<path class="fig-star" d="M72 78 l2 5 5 0 -4 3 1 5 -4 -3 -4 3 1 -5 -4 -3 5 0 Z"/><path class="fig-star" d="M88 96 l1.6 4 4 0 -3.2 2.4 1 4 -3.4 -2.4 -3.4 2.4 1 -4 -3.2 -2.4 4 0 Z"/>';
			break;
		case "sorcerer":
			s += '<path class="fig-line fig-thin" d="M70 62 C74 70 86 70 90 62"/>';
			s += '<path class="fig-gem" d="M80 72 L86 80 L80 90 L74 80 Z"/>';
			s += '<path class="fig-magic" d="M58 84 C50 78 52 68 58 66 M102 84 C110 78 108 68 102 66"/>';
			s += '<circle class="fig-magic-dot" cx="54" cy="60" r="2"/><circle class="fig-magic-dot" cx="106" cy="60" r="2"/><circle class="fig-magic-dot" cx="108" cy="94" r="1.6"/>';
			break;
		case "warlock":
			s += `<path class="fig-dark" d="${torsoPath(v)}"/>`;
			s += '<path class="fig-eye-motif" d="M68 82 C74 74 86 74 92 82 C86 90 74 90 68 82 Z"/><circle class="fig-magic-dot" cx="80" cy="82" r="3"/>';
			break;
		case "druid":
			s += '<path class="fig-leaf" d="M64 64 C72 58 88 58 96 64 C90 72 84 68 80 74 C76 68 70 72 64 64 Z"/>';
			s += '<path class="fig-line fig-thin" d="M80 74 L80 104"/><path class="fig-leaf" d="M80 86 C74 82 70 84 68 88 C72 90 78 90 80 86 Z"/><path class="fig-leaf" d="M80 96 C86 92 90 94 92 98 C88 100 82 100 80 96 Z"/>';
			break;
		case "bard":
			const bw = v.dims.waist + 4;
			s += `<path class="fig-sash" d="M${80 - bw} 92 L${80 + bw} 92 L${80 + bw + 1} 100 L${79 - bw} 100 Z"/>`;
			s += '<circle class="fig-gold" cx="80" cy="96" r="3.4"/>';
			break;
		case "rogue":
			s += '<path class="fig-dark" d="M68 60 C74 66 86 66 92 60 L90 70 C84 74 76 74 70 70 Z"/>';
			s += `<path class="fig-line fig-thin" d="M${80 - v.dims.waist - 5} 96 L${80 + v.dims.waist + 5} 96"/><path class="fig-blade" d="M88 98 L92 110 L96 98 Z"/>`;
			break;
		case "ranger":
			s += '<path class="fig-line" d="M66 68 L95 102"/><circle class="fig-leaf" cx="70" cy="72" r="3"/>';
			break;
		default:
			s += '<path class="fig-line" d="M80 62 L80 110"/>';
	}
	return s;
}

function weaponLayer(v: FigureVariant): string {
	switch (v.weapon) {
		case "sword":
			return '<path class="fig-blade" d="M124 100 L142 58 L147 52 L146 66 L131 104 Z"/><path class="fig-line" d="M116 108 L130 98"/>';
		case "dagger":
			return '<path class="fig-blade" d="M124 100 L136 76 L140 72 L138 84 L130 104 Z"/><path class="fig-line" d="M118 106 L130 98"/>';
		case "axe":
			return '<path class="fig-line" d="M122 108 L140 62"/><path class="fig-blade" d="M140 62 C150 58 154 66 150 78 C144 74 140 70 138 66 Z"/>';
		case "mace":
			return '<path class="fig-line" d="M122 108 L138 72"/><circle class="fig-gear" cx="141" cy="64" r="8"/><path class="fig-line fig-thin" d="M141 54 L141 74 M131 64 L151 64"/>';
		case "bow":
			return '<path class="fig-line" d="M128 52 C142 78 142 104 128 130"/><path class="fig-line fig-thin" d="M128 52 L128 130"/><path class="fig-line fig-thin" d="M112 91 L132 91"/>';
		case "staff":
			return '<path class="fig-line" d="M126 128 L134 48"/><circle class="fig-gem" cx="135" cy="42" r="5"/>';
		case "sling":
			return '<path class="fig-line fig-thin" d="M122 104 C130 92 138 90 144 96"/><circle class="fig-gear" cx="145" cy="97" r="3.4"/>';
		default:
			return "";
	}
}

function sideProp(v: FigureVariant): string {
	// Class props in the off hand when no shield is equipped.
	if (v.shield) {
		return '<path class="fig-gear" d="M24 88 C32 84 44 84 51 88 L50 116 C44 126 36 131 37 131 C33 128 26 121 25 114 Z"/><path class="fig-line" d="M37 90 L37 126"/>';
	}
	if (v.className === "bard") {
		return '<ellipse class="fig-lute" cx="34" cy="112" rx="13" ry="16" transform="rotate(-18 34 112)"/><circle class="fig-dark" cx="34" cy="108" r="4"/><path class="fig-line" d="M40 100 L54 76"/><path class="fig-line fig-thin" d="M50 74 L58 78"/>';
	}
	if (v.className === "wizard" && v.weapon !== "staff") {
		return '<path class="fig-line" d="M34 132 L28 56"/><circle class="fig-gem" cx="27" cy="50" r="5"/>';
	}
	if (v.className === "warlock") {
		return '<path class="fig-dark" d="M22 98 L40 94 L42 116 L24 120 Z"/><path class="fig-eye-motif" d="M27 107 C30 103 35 103 38 107 C35 111 30 111 27 107 Z"/>';
	}
	if (v.className === "druid") {
		return '<path class="fig-line" d="M36 124 L30 84"/><path class="fig-leaf" d="M30 84 C24 78 24 70 28 66 C33 71 33 79 30 84 Z"/><path class="fig-leaf" d="M31 96 C37 92 42 94 43 98 C39 101 33 100 31 96 Z"/>';
	}
	return "";
}

/** Full SVG markup for the cut-out figure. */
export function figureSvg(snapshot: CharacterSnapshot): string {
	const v = figureVariant(snapshot);
	const skin = skinClass(v.race);
	const transform = v.build === "small"
		? ' transform="translate(80 198) scale(0.84) translate(-80 -198)"'
		: v.build === "broad"
			? ' transform="translate(80 198) scale(1.1 0.95) translate(-80 -198)"'
			: "";
	const helm = v.helm
		? '<path class="fig-gear" d="M61 38 C63 22 74 15 80 15 C89 15 98 23 99 38 L92 34 C86 30 74 30 68 34 Z"/>'
		: "";
	const bareFeet = v.race === "halfling" && !v.boots;
	return `
<svg viewBox="0 0 160 220" role="img" aria-label="">
	<path class="cut-line" d="M18 14 C60 6 104 8 142 13 C148 70 147 150 141 206 C100 213 58 212 19 207 C12 145 13 72 18 14 Z"/>
	<g${transform}>
	${backLayer(v)}
	<path class="fig-cloth" d="M${80 - v.dims.hip + 2} 110 L60 152 L74 152 L79 122 L84 152 L99 152 L${80 + v.dims.hip - 2} 110 C86 114 74 114 ${80 - v.dims.hip + 2} 110 Z"/>
	<path class="fig-line" d="M66 152 L65 182"/>
	<path class="fig-line" d="M93 152 L94 182"/>
	${bareFeet
		? `<path class="${skin}" d="M54 186 C62 182 72 183 74 188 L74 192 L53 192 Z"/><path class="${skin}" d="M86 188 C88 183 98 182 106 186 L107 192 L86 192 Z"/>`
		: `<path class="${v.boots ? "fig-gear" : "fig-line"}" d="M56 184 C64 181 72 182 74 186 L74 191 L55 191 Z"/><path class="${v.boots ? "fig-gear" : "fig-line"}" d="M86 186 C88 182 97 181 104 184 L105 191 L86 191 Z"/>`}
	${torsoLayer(v)}
	<path class="fig-line" d="M${80 - v.dims.shoulder} 66 C52 76 44 90 40 104"/>
	<path class="fig-line" d="M${80 + v.dims.shoulder} 66 C108 75 116 88 121 101"/>
	${v.className === "monk" ? '<path class="fig-sash" d="M44 94 L52 100 M112 92 L119 98"/>' : ""}
	<circle class="${skin}" cx="39" cy="107" r="5"/>
	<circle class="${skin}" cx="122" cy="104" r="5"/>
	${sideProp(v)}
	${weaponLayer(v)}
	${headLayer(v)}
	${classHat(v)}
	${helm}
	</g>
</svg>`;
}
