import { Class } from "./Class.js";

export class ClassMonk extends Class
{
	constructor(name: string, hd: string, base: number, md: string, basem: number,
		description: string)
	{
		super(name, hd, base, md, basem, description);
	}
}
