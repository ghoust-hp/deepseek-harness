"""Print restorable, configuration-only SQLite inserts from the local crawler."""
import sqlite3
import sys
from pathlib import Path

TABLES = {
    "sites": "id revision name baseUrl allowedHosts notes enabled watermarkName watermarkPosition createdAt updatedAt",
    "rules": "id siteId revision name activeRevisionId createdAt updatedAt",
    "rule_revisions": "id ruleId number rule pythonCode testedAt createdAt",
    "sync_targets": "id name host port database username password imageOrigin apkDownloadPrefix createdAt updatedAt",
    "field_mappings": "id targetId table fields createdAt updatedAt",
    "crawler_settings": "id requestIntervalSeconds requestTimeoutSeconds softwareDownloadTimeoutSeconds detailConcurrency imageConcurrency",
    "request_rates": "id requestsPerMinute",
    "system_settings": "id requestTimeoutSeconds",
    "rewrite_prompts": "id prompts activeId",
}


def export(path):
    db = sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)
    statements = ["BEGIN;"]
    try:
        db.execute("BEGIN")
        for suffix, fields in TABLES.items():
            columns = fields.split()
            table = "u_site_crawler_" + suffix
            names = ", ".join(f'"{col}"' for col in columns)
            values = ", ".join(
                "quote('')" if col == "password" else f'quote("{table}"."{col}")'
                for col in columns
            )
            for row in db.execute(f'SELECT {values} FROM "{table}" ORDER BY id'):
                statements.append(f'INSERT INTO "{table}" ({names}) VALUES ({", ".join(row)});')
    finally:
        db.close()
    return "\n".join([*statements, "COMMIT;"])


if __name__ == "__main__":
    source = Path(sys.argv[1]).expanduser() if len(sys.argv) > 1 else Path.home() / ".dsh/site-crawler/site-crawler.db"
    print(export(source))
