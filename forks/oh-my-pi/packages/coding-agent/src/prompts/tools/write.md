SHOULD `edit` existing files; `write` for required new files or whole-file replacement. NEVER create docs or emojis unless requested.
<<<<<<< 57e7760c92a29b64cdb18ef9c46dbad2dc73d25c
For an empty write to a non-empty file, set `overwrite: true` when you intend to empty it.
{{#if readActive}}Archive members and SQLite rows are writable too: xd://read/sources.{{else}}`archive.ext:member`: ZIP/tar families and `.asar` writable, others read-only. `db.sqlite:table`: insert; `db.sqlite:table:key`: JSON update, empty content deletes.{{/if}}
=======
{% if readActive %}Archive members and SQLite rows are writable too: help://read/sources.{% else %}`archive.ext:member`: ZIP/tar families and `.asar` writable, others read-only. `db.sqlite:table`: insert; `db.sqlite:table:key`: JSON update, empty content deletes.{% endif %}
>>>>>>> 9e4b1f6f5079f6c9833ae47b2726c779de32da8a
