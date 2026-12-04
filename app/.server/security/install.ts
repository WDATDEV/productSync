/**
 * Side-effect import: load .env, then install process hardening (TLS minimum,
 * log redaction, known-secret registry). Imported first by shopify.server.ts
 * (web) and worker/index.ts (worker).
 */
import "../config/env";
import { installHardening } from "./hardening";

installHardening();
