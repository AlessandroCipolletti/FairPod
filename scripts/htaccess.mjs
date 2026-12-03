import { normalizeBase } from './env.mjs'

export function renderHtaccess(basePath) {
  const base = normalizeBase(basePath, '/')
  return `RewriteEngine On
RewriteBase ${base}
Options -Indexes

<Files ".env">
  Require all denied
</Files>

RewriteRule (^|/)\\.env$ - [F,L]
RewriteRule \\.sqlite$ - [F,L]

RewriteRule ^api/index\\.php$ - [L]
RewriteRule ^api(?:/.*)?$ api/index.php [QSA,L]

RewriteCond %{REQUEST_FILENAME} -f [OR]
RewriteCond %{REQUEST_FILENAME} -d
RewriteRule ^ - [L]

RewriteRule ^ index.html [L]
`
}

export function renderUserIni() {
  return `upload_max_filesize = 512M
post_max_size = 512M
max_execution_time = 300
max_input_time = 300
memory_limit = 512M
`
}
