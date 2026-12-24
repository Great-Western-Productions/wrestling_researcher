-- pwr_reader is the login behind the MCP server's read-only token
-- (lib/db/reader.ts). It is created without LOGIN or a password; gwp_infra
-- adds both. A role belongs to the whole Postgres server, so it can already
-- exist when this database is rebuilt.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pwr_reader') THEN
    CREATE ROLE pwr_reader NOLOGIN;
  END IF;
END
$$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO pwr_reader;
--> statement-breakpoint
GRANT SELECT ON ALL TABLES IN SCHEMA public TO pwr_reader;
--> statement-breakpoint
-- Accounts hold password hashes, and the audit log holds script text. A table
-- added later is unreadable until its own migration grants SELECT.
REVOKE ALL ON auth_user, auth_account, auth_session, auth_verification_token, mcp_audit_log
  FROM pwr_reader;
