# Changelog

## 2.2.0

- Sync with the Borea CLI 2.2.0 core and its 395-rule catalog.
- Check repository instruction files for Clone-and-Pwn prompt injection (LG015, LG016, LG017).
- Flag terminal escapes, encoded directives, and look-alike names in MCP metadata (MG015, MG016, MG017).
- Show OWASP LLM 2025, MITRE ATLAS, and AVID tags alongside compliance controls on hover and in the rule catalog.

## 2.1.0

- Sync the editor with the Borea CLI 2.1.0 core.
- Show mapped SOC 2, ISO 27001, HIPAA, and PCI DSS 4.0 controls on diagnostic hover and in the searchable rule catalog.
- Document `borea hook install`, `borea mcp-lock`, and `governance.borean.dev`.

## 2.0.0

- Use the Borea CLI core for local editor scans. Includes 25 static engines and the 389-rule catalog across 27 engines.
- Read workspace policy and baselines. Add inline waivers where the file format supports comments.
- Show rule details on hover, and offer core fixes on individual findings or across the current file.
- Add a searchable rule catalog with links to engine documentation.

## 1.0.0

- Check local files with 13 Borea engines in VS Code and Cursor.
- Show rule links and suggested fixes in Problems. Filter findings by severity or engine.
- Scan the current file or workspace from the Command Palette.
- Apply quick fixes for Nginx version disclosure, blocking index builds and cron schedules affected by daylight saving time.
