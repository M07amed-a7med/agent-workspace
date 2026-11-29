ALTER TABLE "chats" ADD COLUMN "sandbox_id" text;--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "sandbox_status" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "sandbox_error" text;--> statement-breakpoint
ALTER TABLE "chats" ADD COLUMN "resume_state" jsonb;