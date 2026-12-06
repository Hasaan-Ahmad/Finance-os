// Reference data seed: ISO 4217 currencies. Idempotent; safe to run repeatedly.
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { CURRENCIES } from "../src/shared/currencies";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });

async function main() {
  for (const c of CURRENCIES) {
    await prisma.currency.upsert({
      where: { code: c.code },
      create: { code: c.code, name: c.name, minorUnits: c.minorUnits, symbol: c.symbol },
      update: { name: c.name, minorUnits: c.minorUnits, symbol: c.symbol },
    });
  }
  console.log(`Seeded ${CURRENCIES.length} currencies.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
