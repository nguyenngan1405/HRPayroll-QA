// Gop 02_CO_SO_DU_LIEU/schema/*.sql (theo thu tu so) thanh 02_CO_SO_DU_LIEU/install.sql de dan 1 lan vao Supabase.
// Chay sau khi sua bat ky file schema nao:  npm run db:bundle   (kiem thu se bao loi neu install.sql bi cu)
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const dbDir = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), '02_CO_SO_DU_LIEU');
export function schemaFiles() { return fs.readdirSync(path.join(dbDir, 'schema')).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort(); }
export function buildInstallSql() {
  const parts = schemaFiles().map((f) => fs.readFileSync(path.join(dbDir, 'schema', f), 'utf8').replace(/\r\n/g, '\n').trimEnd());
  return `-- =============================================================================
-- HRPayroll · install.sql
-- Tạo toàn bộ cơ sở dữ liệu (25 bảng nghiệp vụ, khóa ngoại, RLS, trigger) trong một lần chạy.
-- Dùng cho Supabase SQL Editor: dán toàn bộ file → Run. Chạy lại an toàn, không xóa dữ liệu.
-- FILE SINH TỰ ĐỘNG từ schema/${schemaFiles()[0]} … schema/${schemaFiles().at(-1)} — không sửa trực tiếp;
-- sửa file trong schema/ rồi chạy: npm run db:bundle
-- =============================================================================

${parts.join('\n\n')}
`;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  fs.writeFileSync(path.join(dbDir, 'install.sql'), buildInstallSql());
  console.log(`Da tao 02_CO_SO_DU_LIEU/install.sql tu ${schemaFiles().length} file schema.`);
}
