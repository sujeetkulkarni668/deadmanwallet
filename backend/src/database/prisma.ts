import { PrismaClient } from "@prisma/client";

export function createPrisma(): PrismaClient {
  return new PrismaClient({ log: [{ emit: "event", level: "error" }] });
}

export type Db = PrismaClient;
