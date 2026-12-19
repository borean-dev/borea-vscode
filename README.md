# Borea Inline Guard

Catch a Terraform plan that deletes a database before it creates the replacement. Borea marks the `actions` line in VS Code and Cursor so you can check the backup before you apply the plan.

## Run a scan

Open a supported file. Borea checks it on open, on save and 150 ms after your last edit. Open **Problems** to see the rule, risk and suggested fix. Select a rule ID to open the tool's website in your browser.

- **Borea: Scan Current File** checks the active editor, including unsaved edits.
- **Borea: Scan Workspace** checks matching local files, including closed files. It skips `.git`, `node_modules`, `build`, `dist` and `.next` directories during file search. The status bar shows the finding count. Select it to scan again.

Try `server_tokens on;` in `nginx.conf`. Use **Quick Fix** on the marked line to set `server_tokens off;`. Borea also offers `CREATE INDEX CONCURRENTLY` for PostgreSQL and `CRON_TZ=UTC` for cron jobs in the 02:00 hour. Run concurrent index builds outside a transaction. Check that your scheduler supports `CRON_TZ` and that UTC suits the following jobs too.

## File coverage

| Files | Engines | Examples |
| --- | --- | --- |
| `.github/workflows/*.yml`, `.github/workflows/*.yaml` | GHALint | Mutable action tags, event data in shell scripts |
| `*.tf` | SGBrake, S3Guard, IAMLeast | Public SSH, public bucket access, wildcard permissions |
| `*tfplan*.json` | PlanBrake | Destructive replacements, bulk deletes |
| Kubernetes `.yaml` and `.yml` | KubeGate, RBACLint | Privileged pods, cluster-admin bindings |
| `*.sql` | DDLWatch | Blocking index builds, table rewrites |
| `mcp.json`, `*claude_desktop_config*.json` | MCPGuard | Unpinned package runners, hidden instructions |
| `nginx*.conf` | NginxSec | Version disclosure, obsolete TLS protocols |
| `crontab`, `*cron*` | CronLint | Missing calendar dates, jobs skipped at clock changes |
| `*.pem`, `*.crt` | CertLint | Private keys, expired PEM certificates |
| `.env.example`, `.env.template` | EnvGuard | Credential patterns in sample values |

## Settings

```json
{
  "borea.enabled": true,
  "borea.minSeverity": "low",
  "borea.disabledEngines": []
}
```

Set `borea.minSeverity` to `low`, `medium`, `high` or `critical`. Low findings appear as information, medium as warnings, and high and critical as errors. To skip engines, use their names from the table, for example `["CronLint", "DDLWatch"]`.

## Privacy and limits

Scans run locally with no network calls, telemetry or external runtime packages. Diagnostics use fixed rule text rather than source values. The editor loads file contents into memory. Borea never runs the commands it reads.

The checks match patterns in individual files. They can miss values supplied by Terraform modules, templated YAML or included configs. JSON checks wait for valid JSON. A clean scan does not verify deployed permissions, backups or database lock behavior.

## Build from source

With Bun installed, run:

```sh
bun install --frozen-lockfile
bun run typecheck
bun run build && bun test
```

The build writes `dist/extension.js`. To try it in VS Code, run `code --extensionDevelopmentPath="$PWD"` from the repository root. For a packaged build, choose **Extensions: Install from VSIX** in VS Code or Cursor.

[MIT license](LICENSE)
