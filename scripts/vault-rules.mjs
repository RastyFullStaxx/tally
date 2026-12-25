// Who can touch whose copy: `npm run check:vault`. It runs supabase/migrations on a throwaway Postgres and then tries to get
// at another account's row in every way the API would allow. Needs Postgres 15 or later on this computer; set PGBIN to its
// bin folder if it isn't found. The database lives in a temporary folder, listens on this computer only, and is deleted.
import { execFile, execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"

function findPostgres() {
  if (process.env.PGBIN) return process.env.PGBIN
  for (const base of ["C:/Program Files/PostgreSQL", "/usr/lib/postgresql", "/opt/homebrew/opt"]) {
    if (!existsSync(base)) continue
    const versions = readdirSync(base).filter((v) => existsSync(join(base, v, "bin", process.platform === "win32" ? "initdb.exe" : "initdb")))
    if (versions.length) return join(base, versions.sort((a, b) => parseInt(b.replace(/\D+/, "")) - parseInt(a.replace(/\D+/, "")))[0], "bin")
  }
  console.error("Postgres isn't here. Install it, or set PGBIN to the folder with initdb and psql in it.")
  process.exit(1)
}
const bin = (name) => join(findPostgres(), name)
const freePort = () =>
  new Promise((done) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })

const home = mkdtempSync(join(tmpdir(), "tally-vault-"))
const port = await freePort()
const ANA = "00000000-0000-4000-8000-00000000000a"
const BEN = "00000000-0000-4000-8000-00000000000b"

/** What Supabase has before our file runs: accounts, its roles, and its habit of giving every new table to all of them. */
const SUPABASE = `
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
insert into auth.users values ('${ANA}'), ('${BEN}');`

/** Runs SQL and answers with its rows as text, or with the error's first line. */
const run = (sql) =>
  new Promise((done) => {
    const psql = execFile(
      bin("psql"),
      ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", String(port), "-U", "postgres", "-d", "postgres"],
      { env: { ...process.env, PGCLIENTENCODING: "UTF8" }, maxBuffer: 1 << 26 },
      (error, out, err) => done(error ? `error: ${/ERROR:\s*(.*)/.exec(err)?.[1].trim() ?? err}` : out.trim())
    )
    psql.stdin.end(sql)
  })
/** The same as an API request does it: a role, and who the token says it is. */
const as = (role, who, sql) => run(`set role ${role}; set request.jwt.claims = '${who ? JSON.stringify({ sub: who }) : ""}';\n${sql}`)

let failed = 0
async function expect(what, answer, wanted) {
  const got = await answer
  const ok = wanted instanceof RegExp ? wanted.test(got) : got === wanted
  if (!ok) failed++
  console.log(ok ? `ok   ${what}` : `FAIL ${what}\n     wanted ${wanted}, got ${got.slice(0, 200)}`)
}
const DENIED = /^error: permission denied/
const SLOTS = `'{"recovery":{}}'`

try {
  execFileSync(bin("initdb"), ["-D", home, "-U", "postgres", "-A", "trust", "-E", "UTF8", "--locale=C"], { stdio: "ignore" })
  execFileSync(bin("pg_ctl"), ["-D", home, "-w", "-l", join(home, "log.txt"), "-o", `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off`, "start"], { stdio: "ignore" })
  await expect("the ground Supabase provides", run(SUPABASE), "")
  for (const file of readdirSync("supabase/migrations").sort()) await expect(`${file} runs`, run(readFileSync(join("supabase/migrations", file), "utf8")), "")

  console.log("\nYour own copy")
  await expect("the first save makes your row, at version 1", as("authenticated", ANA, `insert into vaults (slots, body) values (${SLOTS}, 'one') returning user_id, version`), `${ANA}|1`)
  await expect("a second first save is refused", as("authenticated", ANA, `insert into vaults (slots, body) values (${SLOTS}, 'again')`), /duplicate key/)
  await expect("saving over the version you read raises it", as("authenticated", ANA, `update vaults set body = 'two' where user_id = '${ANA}' and version = 1 returning version`), "2")
  await expect("saving over an old version changes nothing", as("authenticated", ANA, `update vaults set body = 'late' where user_id = '${ANA}' and version = 1 returning version`), "")
  await expect("you read back what you saved", as("authenticated", ANA, "select version, body from vaults"), "2|two")

  console.log("\nSomebody else's")
  await expect("Ben sees no rows at all", as("authenticated", BEN, "select count(*) from vaults"), "0")
  await expect("Ben can't change Ana's", as("authenticated", BEN, `update vaults set body = 'mine now' where user_id = '${ANA}' returning version`), "")
  await expect("Ben can't delete Ana's", as("authenticated", BEN, `delete from vaults where user_id = '${ANA}' returning version`), "")
  await expect("Ben can't make a row for Ana", as("authenticated", BEN, `insert into vaults (user_id, slots, body) values ('${ANA}', ${SLOTS}, 'x')`), DENIED)
  await expect("Ben can't hand his row to Ana", as("authenticated", BEN, `update vaults set user_id = '${ANA}'`), DENIED)
  await expect(
    "an upsert doesn't get around it",
    as("authenticated", BEN, `insert into vaults (user_id, slots, body) values ('${ANA}', ${SLOTS}, 'x') on conflict (user_id) do update set body = 'x'`),
    DENIED
  )
  await expect("nobody can empty the table", as("authenticated", BEN, "truncate vaults"), DENIED)
  await expect("nobody can switch the rules off", as("authenticated", BEN, "alter table vaults disable row level security"), /must be owner/)
  await expect("nobody can add a rule", as("authenticated", BEN, "create policy mine on vaults using (true)"), /must be owner/)

  console.log("\nNo account, or the wrong key")
  await expect("signed out reads nothing", as("anon", "", "select * from vaults"), DENIED)
  await expect("signed out writes nothing", as("anon", "", `insert into vaults (slots, body) values (${SLOTS}, 'x')`), DENIED)
  await expect("a token without a name sees nothing", as("authenticated", "", "select count(*) from vaults"), "0")
  await expect("a token without a name makes nothing", as("authenticated", "", `insert into vaults (slots, body) values (${SLOTS}, 'x')`), /^error: (null value|new row violates)/)
  await expect("the secret key reads nothing either", as("service_role", "", "select * from vaults"), DENIED)

  console.log("\nWhat only the database sets")
  await expect("the version", as("authenticated", ANA, "update vaults set version = 99"), DENIED)
  await expect("the time", as("authenticated", ANA, "update vaults set updated_at = '2000-01-01'"), DENIED)
  await expect("the version of a new row", as("authenticated", BEN, `insert into vaults (slots, body, version) values (${SLOTS}, 'x', 99)`), DENIED)
  await expect("a copy over 4 MB is refused", as("authenticated", BEN, `insert into vaults (slots, body) values (${SLOTS}, repeat('x', 4000001))`), /check constraint/)
  await expect("so are slots over 8 KB", as("authenticated", BEN, `insert into vaults (slots, body) values (jsonb_build_object('x', repeat('x', 9000)), 'x')`), /check constraint/)

  console.log("\nTwo phones at the same moment")
  const save = (phone) => as("authenticated", ANA, `begin; update vaults set body = '${phone}' where user_id = '${ANA}' and version = 2 returning version; select pg_sleep(0.5); commit;`)
  const answers = (await Promise.all(["first", "second", "third"].map(save))).map((a) => a.trim())
  await expect("one save wins and the others are told to merge again", Promise.resolve(answers.sort().join(",")), ",,3")
  await expect("and the version went up once", run("select version from vaults"), "3")

  console.log("\nLeaving")
  await expect("you can delete your copy", as("authenticated", ANA, `delete from vaults where user_id = '${ANA}' returning version`), "3")
  await as("authenticated", ANA, `insert into vaults (slots, body) values (${SLOTS}, 'back')`)
  await expect("deleting the account takes its copy with it", run(`delete from auth.users where id = '${ANA}'; select count(*) from vaults`), "0")
} finally {
  try {
    execFileSync(bin("pg_ctl"), ["-D", home, "-m", "immediate", "-w", "stop"], { stdio: "ignore" })
  } catch {
    // It never started.
  }
  rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
console.log(failed ? `\n${failed} failed.` : "\nNobody gets at anyone else's copy.")
process.exit(failed ? 1 : 0)
