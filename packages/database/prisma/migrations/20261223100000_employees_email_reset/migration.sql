-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE', 'OTHER');

-- CreateEnum
CREATE TYPE "MaritalStatus" AS ENUM ('SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED');

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "aadhaarEnc" TEXT,
ADD COLUMN     "aadhaarHash" TEXT,
ADD COLUMN     "aadhaarLast4" TEXT,
ADD COLUMN     "alternateMobile" TEXT,
ADD COLUMN     "bankAccountEnc" TEXT,
ADD COLUMN     "bankAccountHolder" TEXT,
ADD COLUMN     "bankAccountLast4" TEXT,
ADD COLUMN     "bankIfsc" TEXT,
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "bloodGroup" TEXT,
ADD COLUMN     "confirmationDate" DATE,
ADD COLUMN     "currentAddress" TEXT,
ADD COLUMN     "dateOfBirth" DATE NOT NULL,
ADD COLUMN     "emergencyContactName" TEXT,
ADD COLUMN     "emergencyContactPhone" TEXT,
ADD COLUMN     "emergencyContactRelation" TEXT,
ADD COLUMN     "esiNumber" TEXT,
ADD COLUMN     "gender" "Gender" NOT NULL,
ADD COLUMN     "maritalStatus" "MaritalStatus",
ADD COLUMN     "mobile" TEXT NOT NULL,
ADD COLUMN     "nationality" TEXT NOT NULL DEFAULT 'Indian',
ADD COLUMN     "panEnc" TEXT,
ADD COLUMN     "panHash" TEXT,
ADD COLUMN     "panLast4" TEXT,
ADD COLUMN     "permanentAddress" TEXT,
ADD COLUMN     "personalEmail" TEXT,
ADD COLUMN     "probationEndDate" DATE,
ADD COLUMN     "uan" TEXT,
ALTER COLUMN "workEmail" DROP NOT NULL,
ALTER COLUMN "dateOfJoining" SET NOT NULL;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "employeeCodeNext" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "employeeCodePadding" INTEGER NOT NULL DEFAULT 3,
ADD COLUMN     "employeeCodePrefix" TEXT NOT NULL DEFAULT 'ONC-';

-- CreateTable
CREATE TABLE "PasswordResetToken" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");

-- CreateIndex
CREATE INDEX "PasswordResetToken_userId_usedAt_idx" ON "PasswordResetToken"("userId", "usedAt");

-- CreateIndex
CREATE INDEX "Employee_organizationId_mobile_idx" ON "Employee"("organizationId", "mobile");

-- CreateIndex
CREATE INDEX "Employee_lastName_firstName_idx" ON "Employee"("lastName", "firstName");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_organizationId_panHash_key" ON "Employee"("organizationId", "panHash");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_organizationId_aadhaarHash_key" ON "Employee"("organizationId", "aadhaarHash");

-- AddForeignKey
ALTER TABLE "PasswordResetToken" ADD CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

