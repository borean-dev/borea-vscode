# Changelog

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
