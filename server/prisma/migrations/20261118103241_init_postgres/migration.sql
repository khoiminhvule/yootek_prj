-- CreateEnum
CREATE TYPE "DeviceType" AS ENUM ('DUST_PM25', 'CO2_SENSOR', 'TEMP_HUMIDITY', 'BUTTON', 'LCD_1602', 'FAN', 'LED', 'BUZZER', 'LIGHT', 'SCREEN', 'PUMP', 'MIST', 'SOLAR', 'WIND');

-- CreateEnum
CREATE TYPE "DeviceKind" AS ENUM ('SENSOR', 'ACTUATOR');

-- CreateEnum
CREATE TYPE "PortKind" AS ENUM ('DI', 'DO', 'AI', 'PWM', 'I2C', 'SPI', 'ONEWIRE');

-- CreateEnum
CREATE TYPE "BoardMode" AS ENUM ('ESP32_8DI8DO');

-- CreateEnum
CREATE TYPE "AnimationTrigger" AS ENUM ('WHILE_ON', 'ON_TURN_ON', 'ON_TURN_OFF');

-- CreateEnum
CREATE TYPE "SchoolLevel" AS ENUM ('PRIMARY', 'SECONDARY', 'HIGH');

-- CreateEnum
CREATE TYPE "ScenarioRunSource" AS ENUM ('SIMULATION', 'LIVE');

-- CreateEnum
CREATE TYPE "CommandStatus" AS ENUM ('PENDING', 'ACKED', 'TIMEOUT', 'FAILED');

-- CreateTable
CREATE TABLE "Diorama" (
    "id" TEXT NOT NULL,
    "slug" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sceneType" TEXT NOT NULL DEFAULT 'procedural',
    "proceduralKey" TEXT DEFAULT 'weather_station',
    "modelUrl" TEXT,
    "templateId" TEXT,
    "scenarioId" TEXT,
    "lcdGreeting" TEXT NOT NULL DEFAULT 'YooLab KHTN 6-9',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Diorama_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Gateway" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "macAddress" TEXT NOT NULL,
    "boardModel" TEXT NOT NULL DEFAULT 'WAVESHARE_S3_8DI_8RO',
    "isVirtual" BOOLEAN NOT NULL DEFAULT true,
    "config" JSONB,
    "configScannedAt" TIMESTAMP(3),
    "online" BOOLEAN NOT NULL DEFAULT false,
    "lastSeenAt" TIMESTAMP(3),
    "firmware" TEXT,
    "ipAddress" TEXT,
    "dioramaId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Gateway_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "slug" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "deviceType" "DeviceType" NOT NULL,
    "kind" "DeviceKind" NOT NULL,
    "ipAddress" TEXT,
    "gatewayId" TEXT,
    "attributes" JSONB NOT NULL,
    "attributeMapping" JSONB NOT NULL,
    "lastActive" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PortAssignment" (
    "id" TEXT NOT NULL,
    "gatewayId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "attrKey" TEXT NOT NULL,
    "portKind" "PortKind" NOT NULL,
    "portIndex" INTEGER NOT NULL,
    "busAddress" TEXT,
    "mode" TEXT,
    "acked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PortAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DioramaObjectBinding" (
    "id" TEXT NOT NULL,
    "dioramaId" TEXT NOT NULL,
    "objectName" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,

    CONSTRAINT "DioramaObjectBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DioramaAnimationBinding" (
    "id" TEXT NOT NULL,
    "dioramaId" TEXT NOT NULL,
    "clipName" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "trigger" "AnimationTrigger" NOT NULL DEFAULT 'WHILE_ON',

    CONSTRAINT "DioramaAnimationBinding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DioramaObjectTopic" (
    "id" TEXT NOT NULL,
    "dioramaId" TEXT NOT NULL,
    "objectName" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,

    CONSTRAINT "DioramaObjectTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DioramaTemplate" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" "SchoolLevel" NOT NULL,
    "subject" TEXT NOT NULL,
    "boardMode" "BoardMode" NOT NULL,
    "proceduralKey" TEXT NOT NULL,
    "estimatedCostVnd" INTEGER NOT NULL,
    "bom" JSONB NOT NULL,
    "blueprint" JSONB NOT NULL,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DioramaTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationScenario" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "learningStory" TEXT NOT NULL,
    "tasks" TEXT NOT NULL,
    "durationS" INTEGER NOT NULL DEFAULT 60,
    "rules" JSONB NOT NULL,
    "stimuli" JSONB NOT NULL,
    "objectives" JSONB NOT NULL,
    "starterPython" TEXT NOT NULL,
    "starterBlocks" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationScenario_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScenarioRun" (
    "id" TEXT NOT NULL,
    "scenarioId" TEXT NOT NULL,
    "dioramaId" TEXT,
    "source" "ScenarioRunSource" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "passed" BOOLEAN,
    "score" INTEGER,
    "result" JSONB,

    CONSTRAINT "ScenarioRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningTopic" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "structure" TEXT,
    "principle" TEXT,
    "deviceType" "DeviceType",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningTopic_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningTopicComponent" (
    "id" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "imageUrl" TEXT,
    "modelUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "LearningTopicComponent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommandLog" (
    "id" TEXT NOT NULL,
    "correlationId" TEXT NOT NULL,
    "gatewayId" TEXT NOT NULL,
    "deviceId" TEXT,
    "type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "CommandStatus" NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ackedAt" TIMESTAMP(3),

    CONSTRAINT "CommandLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TelemetrySample" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attrKey" TEXT NOT NULL,
    "numValue" DOUBLE PRECISION,
    "strValue" TEXT,

    CONSTRAINT "TelemetrySample_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventLog" (
    "id" TEXT NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "level" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "data" JSONB,

    CONSTRAINT "EventLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Diorama_slug_key" ON "Diorama"("slug");

-- CreateIndex
CREATE INDEX "Diorama_templateId_idx" ON "Diorama"("templateId");

-- CreateIndex
CREATE INDEX "Diorama_scenarioId_idx" ON "Diorama"("scenarioId");

-- CreateIndex
CREATE UNIQUE INDEX "Gateway_macAddress_key" ON "Gateway"("macAddress");

-- CreateIndex
CREATE INDEX "Gateway_dioramaId_idx" ON "Gateway"("dioramaId");

-- CreateIndex
CREATE UNIQUE INDEX "Device_slug_key" ON "Device"("slug");

-- CreateIndex
CREATE INDEX "Device_gatewayId_idx" ON "Device"("gatewayId");

-- CreateIndex
CREATE INDEX "Device_deviceType_idx" ON "Device"("deviceType");

-- CreateIndex
CREATE INDEX "PortAssignment_gatewayId_idx" ON "PortAssignment"("gatewayId");

-- CreateIndex
CREATE UNIQUE INDEX "PortAssignment_deviceId_attrKey_key" ON "PortAssignment"("deviceId", "attrKey");

-- CreateIndex
CREATE UNIQUE INDEX "PortAssignment_gatewayId_portKind_portIndex_busAddress_key" ON "PortAssignment"("gatewayId", "portKind", "portIndex", "busAddress");

-- CreateIndex
CREATE INDEX "DioramaObjectBinding_deviceId_idx" ON "DioramaObjectBinding"("deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "DioramaObjectBinding_dioramaId_objectName_key" ON "DioramaObjectBinding"("dioramaId", "objectName");

-- CreateIndex
CREATE INDEX "DioramaAnimationBinding_deviceId_idx" ON "DioramaAnimationBinding"("deviceId");

-- CreateIndex
CREATE UNIQUE INDEX "DioramaAnimationBinding_dioramaId_clipName_key" ON "DioramaAnimationBinding"("dioramaId", "clipName");

-- CreateIndex
CREATE INDEX "DioramaObjectTopic_topicId_idx" ON "DioramaObjectTopic"("topicId");

-- CreateIndex
CREATE UNIQUE INDEX "DioramaObjectTopic_dioramaId_objectName_key" ON "DioramaObjectTopic"("dioramaId", "objectName");

-- CreateIndex
CREATE UNIQUE INDEX "DioramaTemplate_slug_key" ON "DioramaTemplate"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationScenario_slug_key" ON "AutomationScenario"("slug");

-- CreateIndex
CREATE INDEX "AutomationScenario_templateId_idx" ON "AutomationScenario"("templateId");

-- CreateIndex
CREATE INDEX "ScenarioRun_scenarioId_idx" ON "ScenarioRun"("scenarioId");

-- CreateIndex
CREATE INDEX "ScenarioRun_dioramaId_idx" ON "ScenarioRun"("dioramaId");

-- CreateIndex
CREATE UNIQUE INDEX "LearningTopic_slug_key" ON "LearningTopic"("slug");

-- CreateIndex
CREATE INDEX "LearningTopicComponent_topicId_idx" ON "LearningTopicComponent"("topicId");

-- CreateIndex
CREATE UNIQUE INDEX "CommandLog_correlationId_key" ON "CommandLog"("correlationId");

-- CreateIndex
CREATE INDEX "CommandLog_gatewayId_sentAt_idx" ON "CommandLog"("gatewayId", "sentAt");

-- CreateIndex
CREATE INDEX "TelemetrySample_deviceId_ts_idx" ON "TelemetrySample"("deviceId", "ts");

-- AddForeignKey
ALTER TABLE "Diorama" ADD CONSTRAINT "Diorama_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DioramaTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Diorama" ADD CONSTRAINT "Diorama_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "AutomationScenario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gateway" ADD CONSTRAINT "Gateway_dioramaId_fkey" FOREIGN KEY ("dioramaId") REFERENCES "Diorama"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Device" ADD CONSTRAINT "Device_gatewayId_fkey" FOREIGN KEY ("gatewayId") REFERENCES "Gateway"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortAssignment" ADD CONSTRAINT "PortAssignment_gatewayId_fkey" FOREIGN KEY ("gatewayId") REFERENCES "Gateway"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PortAssignment" ADD CONSTRAINT "PortAssignment_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DioramaObjectBinding" ADD CONSTRAINT "DioramaObjectBinding_dioramaId_fkey" FOREIGN KEY ("dioramaId") REFERENCES "Diorama"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DioramaObjectBinding" ADD CONSTRAINT "DioramaObjectBinding_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DioramaAnimationBinding" ADD CONSTRAINT "DioramaAnimationBinding_dioramaId_fkey" FOREIGN KEY ("dioramaId") REFERENCES "Diorama"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DioramaAnimationBinding" ADD CONSTRAINT "DioramaAnimationBinding_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DioramaObjectTopic" ADD CONSTRAINT "DioramaObjectTopic_dioramaId_fkey" FOREIGN KEY ("dioramaId") REFERENCES "Diorama"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DioramaObjectTopic" ADD CONSTRAINT "DioramaObjectTopic_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "LearningTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationScenario" ADD CONSTRAINT "AutomationScenario_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "DioramaTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScenarioRun" ADD CONSTRAINT "ScenarioRun_scenarioId_fkey" FOREIGN KEY ("scenarioId") REFERENCES "AutomationScenario"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScenarioRun" ADD CONSTRAINT "ScenarioRun_dioramaId_fkey" FOREIGN KEY ("dioramaId") REFERENCES "Diorama"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningTopicComponent" ADD CONSTRAINT "LearningTopicComponent_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "LearningTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandLog" ADD CONSTRAINT "CommandLog_gatewayId_fkey" FOREIGN KEY ("gatewayId") REFERENCES "Gateway"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommandLog" ADD CONSTRAINT "CommandLog_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TelemetrySample" ADD CONSTRAINT "TelemetrySample_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE CASCADE ON UPDATE CASCADE;
