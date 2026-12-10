# mm-scanner

A command-line scanner that reads the code and settings of a React Native app
and reports large-screen, accessibility and upgrade findings, each with its
evidence (file and line, or setting and value) and a confidence: **sure** or
**check by hand**.

The JSON report is the source of truth; see [docs/json-format-v1.md](docs/json-format-v1.md).

## What it does and does not do

- It **reads only.** It writes nothing into the scanned app; reports go to the
  folder given with `--out`.
- It makes **no network calls.** Code, file names and findings stay on your machine.
- It does not need the app's `node_modules`; it reads source, native settings
  and the lock file.
- A file it cannot read or parse is listed under "not checked" with the reason;
  nothing is skipped silently.

This scan reads code and settings. It does not test the running app and does not make an app compliant; manual testing with assistive technology is still needed.

## Usage

```sh
git clone https://github.com/mobile-modernizer/scanner.git
cd scanner
npm ci
node --import tsx src/cli.ts scan [path] [--root <dir>] [--format md,json,sarif] [--out <dir>] \
  [--fail-on high|medium] [--no-code-text]
```

- `path`: the app folder, or a folder above it (default: the current folder).
- `--root <dir>`: the app folder, relative to `path`, when several apps are found.
- `--format`: comma-separated list (default `md,json`); files `report.json`,
  `report.md`, `report.sarif`.
- `--out <dir>`: output folder (default `./mm-scanner-report`).
- `--fail-on high|medium`: exit 1 when a sure finding of that rank or higher
  remains (findings the team accepted do not count).
- `--no-code-text`: leave code text out of the evidence.
- `--config <file>`: read the config from this file; the app's own is then not read.

Status: in development. This version runs fifteen checks and writes the
report as JSON (report.json), Markdown (report.md) and SARIF (report.sarif).
It reads the config file .mobile-modernizer.yml, and --fail-on sets the exit
code.

## The Markdown report

`report.md` holds the same findings as `report.json`, written to be read. Its
first part is written for the app's owner: the store dates the scan found
something for, the number of findings by rank, how many things could not be
checked, and the limits of the scan. The parts after it are for the
developer: each finding with its fix and every place as file and line, the
findings a person has to check, what the team accepted, what was not checked,
and the config lines that were not applied. See
[docs/report.md](docs/report.md), which also describes `report.sarif`.

## The config file

A team can keep a file `.mobile-modernizer.yml` at the root of its app. In it
the team accepts places of a finding with a reason (`intended`), names its
own text components (`textComponents`) and lists paths to leave out
(`ignore`). An entry that cannot be applied is listed as a stale line in the
report; the file never stops a scan. See [docs/config.md](docs/config.md).

## Exit codes

- `0`: the scan ran. Without `--fail-on` this is the code whatever the
  findings are.
- `1`: with `--fail-on high`, a sure finding of rank high remains; with
  `--fail-on medium`, a sure finding of rank medium or high remains. A finding
  remains when at least one of its places is not accepted in the config file.
  Check-by-hand findings never give `1`.
- `2`: a usage error, such as an unknown option or a value `--fail-on` does not
  take; one line names the option.
- `3`: an unexpected error.

## Development

Node 20 or later.

```sh
npm test            # node --import tsx --test "test/**/*.test.ts"
npm run typecheck   # tsc --noEmit -p .
```

## Licence

Apache-2.0; see [LICENSE](LICENSE).
