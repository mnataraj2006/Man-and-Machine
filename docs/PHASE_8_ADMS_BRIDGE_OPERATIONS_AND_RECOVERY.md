# Man & Machine — Phase 8 ADMS Bridge Operations & Recovery

- **Install / Uninstall**: `ManAndMachine-ADMS-Bridge/Install-ManAndMachineBridge.bat`, `Uninstall-ManAndMachineBridge.bat`
- **Service Control**: `installer/start-service.bat`, `installer/stop-service.bat`, `installer/restart-service.bat`
- **Local Diagnostics**: `http://127.0.0.1:<BRIDGE_PORT>/health` and `/dashboard` (never exposes secrets)
- **Computer Migration**: Run `installer/export-migration.ps1` on source PC (after stopping service), then `installer/import-migration.ps1` on target PC to preserve `outbox_events`, `device_state`, and `event_uid` values.
- **SQLite Storage**: WAL mode with `schema_migrations` table (`v1_registry_tenant_id`); never delete `data/` during recovery as it holds undelivered attendance events.
