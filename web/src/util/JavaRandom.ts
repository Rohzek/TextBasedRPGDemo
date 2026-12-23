/**
 * Exact replication of `java.util.Random` (48-bit LCG), so seeded
 * runs produce identical sequences in the downloadable Java game
 * and this web port. BigInt internally; the public surface mirrors
 * the Java methods the game uses.
 *
 * Algorithm (from the java.util.Random specification):
 *   seed = (seed ^ 0x5DEECE66D) & ((1 << 48) - 1)   on seeding
 *   next(bits): seed = (seed * 0x5DEECE66D + 0xB) & ((1 << 48) - 1),
 *               return the top `bits` bits (signed for bits == 32)
 */
const MULTIPLIER = 0x5deece66dn;
const ADDEND = 0xbn;
const MASK = (1n << 48n) - 1n;

let seedUniquifier = 8682522807148012n;

export class JavaRandom
{
	private seed: bigint;

	/**
	 * `new JavaRandom()` seeds from the clock (like Java's no-arg
	 * constructor; exact value is unspecified there too).
	 * `new JavaRandom(seed)` is `new Random(seed)` in Java.
	 */
	constructor(seed?: number | bigint)
	{
		if (seed === undefined)
		{
			// Java: seedUniquifier * System.nanoTime(), uniquifier
			// advanced by a fixed multiplier each construction.
			seedUniquifier = (seedUniquifier * 181783497276652981n) & ((1n << 64n) - 1n);
			const now = BigInt(Date.now()) * 1000000n
				+ BigInt(Math.floor(Math.random() * 1000000));
			this.seed = JavaRandom.initialScramble(
				BigInt.asIntN(64, seedUniquifier ^ now));
		} else
		{
			this.seed = JavaRandom.initialScramble(BigInt(seed));
		}
	}

	private static initialScramble(seed: bigint): bigint
	{
		return (BigInt.asUintN(64, seed) ^ MULTIPLIER) & MASK;
	}

	/** Java `setSeed(long)`. */
	setSeed(seed: number | bigint): void
	{
		this.seed = JavaRandom.initialScramble(BigInt(seed));
	}

	/**
	 * Java `protected int next(int bits)`: advance the LCG and
	 * return the top `bits` bits. For bits == 32 the result is a
	 * signed 32-bit int, exactly like Java.
	 */
	next(bits: number): number
	{
		this.seed = (this.seed * MULTIPLIER + ADDEND) & MASK;
		const raw = this.seed >> BigInt(48 - bits);
		return bits === 32 ? Number(BigInt.asIntN(32, raw)) : Number(raw);
	}

	/** Java `nextInt()`: a signed 32-bit int. */
	nextInt(): number;
	/** Java `nextInt(int bound)`: uniform in [0, bound). */
	nextInt(bound: number): number;
	nextInt(bound?: number): number
	{
		if (bound === undefined)
		{
			return this.next(32);
		}
		if (bound <= 0)
		{
			throw new Error("bound must be positive");
		}
		// Power-of-two fast path: (bound * next(31)) >> 31, which is
		// next(31) shifted down by the bound's bit count.
		if ((bound & -bound) === bound)
		{
			return this.next(31) >> (31 - Math.log2(bound));
		}
		// Rejection loop. The guard is Java int arithmetic: the sum
		// can overflow signed 32-bit and wrap negative, which is
		// exactly what rejects the biased tail. `| 0` reproduces
		// that wrap.
		let bits = this.next(31);
		let val = bits % bound;
		while (((bits - val + (bound - 1)) | 0) < 0)
		{
			bits = this.next(31);
			val = bits % bound;
		}
		return val;
	}

	/**
	 * Java `nextLong()`: `((long) next(32) << 32) + next(32)`,
	 * signed 64-bit addition quirks and all. Returns bigint so the
	 * full seed survives (dungeon seeds are longs).
	 */
	nextLong(): bigint
	{
		return (BigInt(this.next(32)) << 32n) + BigInt(this.next(32));
	}

	/** Java `nextDouble()`: uniform in [0, 1), 53 bits of precision. */
	nextDouble(): number
	{
		return (this.next(26) * 134217728 + this.next(27)) / 9007199254740992;
	}

	/** Java `nextFloat()`: uniform in [0, 1), 24 bits of precision. */
	nextFloat(): number
	{
		return this.next(24) / 16777216;
	}

	/** Java `nextBoolean()`. */
	nextBoolean(): boolean
	{
		return this.next(1) !== 0;
	}
}
