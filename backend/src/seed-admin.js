
import { PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const email = "admin@krikbuzz.test";
  const password = "admin-password-123";

  const passwordHash = await bcrypt.hash(password, 10);

  const admin = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      role: UserRole.ADMIN
    },
    create: {
      email,
      passwordHash,
      name: "Krikbuzz Admin",
      role: UserRole.ADMIN
    }
  });

  console.log("Admin account ready:", admin.email, admin.role);
}

main()
  .catch((error) => {
    console.error("Admin seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
