import { God } from "./God.js";

export class Gods
{
	static readonly NONE = new God("None", "");
	static readonly BOCCOB = new God("Boccob", "God of magic, arcane knowledge, balance, and foresight.");
	static readonly NERULL = new God("Nerull", "God of death, darkness, murder, and the underworld.");
	static readonly PELOR = new God("Pelor", "God of sun, light, strength, and healing.");
	static readonly EHLONNA = new God("Ehlonna", "Goddess of forests, woodlands, flora & fauna, and fertility.");
	static readonly ERYTHNUL = new God("Erythnul", "God of hate, envy, malice, panic, ugliness, and slaughter.");
	static readonly FHARLANGHN = new God("Fharlanghn", "God of horizons, distance, travel, and roads.");
	static readonly HEIRONEOUS = new God("Heironeous", "God of chivalry, justice, honor, war, daring, and valor.");
	static readonly HEXTOR = new God("Hextor", "God of war, discord, massacres, conflict, fitness, tyranny.");
	static readonly KORD = new God("Kord", "God athletics, sports, brawling, strength, courage.");
	static readonly OBAD_HAI = new God("Obad-Hai", "God of nature, freedom, hunting, and beasts.");
	static readonly OLIDAMMARA = new God("Olidammara", "God of music, revels, wine, rogues, humor, and tricks.");
	static readonly SAINT_CUTHBERT = new God("Saint Cuthbert", "God of common sense, wisdom, zeal, honesty, truth, and discipline.");
	static readonly WEE_JAS = new God("Wee Jas", "Goddess of magic, death, vanity, and law.");
	static readonly GODS: God[] = [Gods.NONE, Gods.BOCCOB, Gods.NERULL, Gods.PELOR, Gods.EHLONNA, Gods.ERYTHNUL, Gods.FHARLANGHN, Gods.HEIRONEOUS, Gods.HEXTOR, Gods.KORD, Gods.OBAD_HAI, Gods.OLIDAMMARA, Gods.SAINT_CUTHBERT, Gods.WEE_JAS];

	private constructor()
	{
	}
}
