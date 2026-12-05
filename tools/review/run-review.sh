#!/bin/bash
# Independent read-only review batches. The reviewer only reads; Claude triages the result.
#
#   tools/review/run-review.sh 12 13            run batches 12 and 13, one after the other
#   tools/review/run-review.sh --at 05:40 12    wait until 05:40 (a usage-limit reset), then run
#
# Batch N needs its scope in docs/reviews/batches/N.txt. The output is docs/reviews/batch-N.md,
# kept as the reviewer wrote it. The reviewer comes from .project/config.json (reviewer.tool, reviewer.model):
# codex (default) or opencode. With "agents" the review runs inside Claude (/devflow:review), not here.
# One run with another reviewer or model: REVIEW_TOOL=opencode REVIEW_MODEL=<model> tools/review/run-review.sh 12
# reviewer.policy "off" refuses; REVIEW_ONCE=1 runs one review anyway (the supervisor asked for it).
# Several Codex accounts (CODEX_HOMES, or "codexHomes" in ~/.claude/devflow.json; see tools/review/usage.mjs):
# before each batch the account with the most room (over REVIEW_MIN_LEFT percent, default 25, in both windows) is
# picked and codex runs with CODEX_HOME set to it; a batch that hits the usage limit is tried once on the next account.
# With one account nothing changes: codex runs with the shell's own CODEX_HOME.
# Stops at the first failure (for example a usage limit) and says where.
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$REPO/docs/reviews"
LOG="$REPO/tools/review/logs"
mkdir -p "$LOG"

cfg() { node -e "const c=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const v=process.argv[2].split('.').reduce((o,k)=>o&&o[k],c);process.stdout.write(v==null?'':String(v))" "$REPO/.project/config.json" "$1" 2>/dev/null; }
TOOL="$(cfg reviewer.tool)"
POLICY="$(cfg reviewer.policy)"; POLICY="${POLICY:-required}"
[ "$TOOL" = "none" ] && { POLICY="off"; TOOL=""; }
MODEL="${REVIEW_MODEL-$(cfg reviewer.model)}"
TOOL="${REVIEW_TOOL:-${TOOL:-codex}}"

if [ "$POLICY" = "off" ] && [ "${REVIEW_ONCE:-}" != "1" ]; then
  echo "Review is off for this project (reviewer.policy). Turn it on with /devflow:review-settings, or run one review with REVIEW_ONCE=1."
  exit 1
fi
if [ "$TOOL" != "codex" ] && [ "$TOOL" != "opencode" ]; then
  echo "reviewer is '$TOOL': this script runs codex or opencode only. Use /devflow:review in Claude."
  exit 1
fi

USAGE_JS="$REPO/tools/review/usage.mjs"
MIN_LEFT="${REVIEW_MIN_LEFT:-25}"
ACCOUNTS=1
if [ "$TOOL" = "codex" ] && [ -f "$USAGE_JS" ]; then
  ACCOUNTS="$(node "$USAGE_JS" --homes 2> /dev/null | grep -c .)"
fi

# Keep Windows out of standby while the batches (or a wait) run.
if command -v powershell.exe > /dev/null 2>&1 && [ -f "$REPO/tools/review/keep-awake.ps1" ]; then
  AWAKE="$LOG/awake.lock"
  : > "$AWAKE"
  trap 'rm -f "$AWAKE"' EXIT
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$(cygpath -w "$REPO/tools/review/keep-awake.ps1")" -LockFile "$(cygpath -w "$AWAKE")" > /dev/null 2>&1 &
fi

if [ "$1" = "--at" ]; then
  # Poll the wall clock: a single long sleep does not count the time the machine was asleep.
  AT="$(date -d "today $2" +%s)" || exit 1
  [ "$AT" -le "$(date +%s)" ] && AT=$((AT + 86400))
  echo "[$(date +%T)] waiting until $(date -d "@$AT" +%T)"
  until [ "$(date +%s)" -ge "$AT" ]; do sleep 60; done
  shift 2
fi

[ $# -eq 0 ] && { echo "Usage: tools/review/run-review.sh [--at HH:MM] <batch number>..."; exit 1; }

for N in "$@"; do
  REPORT="$OUT/batch-$N.md"
  # A report is the reviewer's raw output and is never replaced: a new review takes a new number.
  if [ -e "$REPORT" ]; then
    echo "docs/reviews/batch-$N.md already exists: give the new review the next free number."
    exit 1
  fi
  # The lock claims the number so two runs cannot write the same batch.
  if ! mkdir "$LOG/batch-$N.lock" 2> /dev/null; then
    echo "Batch $N is already running (tools/review/logs/batch-$N.lock)."
    exit 1
  fi
  PROMPT="$LOG/prompt-$N.md"
  ATTEMPT="$LOG/batch-$N.attempt.md"
  rm -f "$ATTEMPT"
  node "$REPO/tools/review/prompt.mjs" "$N" > "$PROMPT" || { rmdir "$LOG/batch-$N.lock"; exit 1; }
  ACCOUNT=""
  if [ "$TOOL" = "codex" ] && [ "${ACCOUNTS:-1}" -gt 1 ]; then
    if ! ACCOUNT="$(node "$USAGE_JS" --pick "$MIN_LEFT")"; then
      rmdir "$LOG/batch-$N.lock"
      echo "Stopped before batch $N: no Codex account has room (node tools/review/usage.mjs lists them)."
      exit 1
    fi
    export CODEX_HOME="$ACCOUNT"
  fi
  BEFORE="$(git -C "$REPO" status --porcelain 2> /dev/null)"
  echo "[$(date +%T)] batch $N start ($TOOL${MODEL:+, $MODEL}${ACCOUNT:+, account $ACCOUNT})"
  if [ "$TOOL" = "codex" ]; then
    codex exec -s read-only ${MODEL:+-m "$MODEL"} -C "$REPO" --color never -o "$ATTEMPT" - < "$PROMPT" > "$LOG/batch-$N.log" 2>&1
    RC=$?
    # A usage limit on one of several accounts: try the next account once. Only the end of the log counts: the
    # rest is the reviewer's transcript, which may quote the same words from the files it read.
    if [ $RC -ne 0 ] && [ -n "$ACCOUNT" ] && tail -n 10 "$LOG/batch-$N.log" | grep -qiE "hit your usage limit|usage_limit_reached"; then
      if NEXT_ACCOUNT="$(node "$USAGE_JS" --pick "$MIN_LEFT" --skip "$ACCOUNT")"; then
        echo "[$(date +%T)] batch $N hit the usage limit on $ACCOUNT; trying account $NEXT_ACCOUNT"
        mv "$LOG/batch-$N.log" "$LOG/batch-$N.limit.log"
        rm -f "$ATTEMPT"
        ACCOUNT="$NEXT_ACCOUNT"
        export CODEX_HOME="$ACCOUNT"
        codex exec -s read-only ${MODEL:+-m "$MODEL"} -C "$REPO" --color never -o "$ATTEMPT" - < "$PROMPT" > "$LOG/batch-$N.log" 2>&1
        RC=$?
      fi
    fi
  else
    # opencode: one batch at a time (parallel runs lock its database); stdin closed or it waits forever.
    # Its "plan" agent is read-only only as far as the user's opencode permissions say (see README).
    opencode run "Follow the instructions in the attached prompt file exactly. Output only the review report." \
      --agent plan ${MODEL:+-m "$MODEL"} --dir "$REPO" -f "$PROMPT" < /dev/null > "$ATTEMPT" 2> "$LOG/batch-$N.log"
    RC=$?
  fi
  rmdir "$LOG/batch-$N.lock"
  AFTER="$(git -C "$REPO" status --porcelain 2> /dev/null)"
  echo "[$(date +%T)] batch $N exit $RC${ACCOUNT:+ (account $ACCOUNT)} (log: tools/review/logs/batch-$N.log)"
  if [ "$BEFORE" != "$AFTER" ]; then
    echo "WARNING: the working tree changed while batch $N ran. A reviewer must only read: check git status before trusting it."
  fi
  if [ $RC -ne 0 ] || [ ! -s "$ATTEMPT" ]; then
    echo "Stopped at batch $N (usage limit or error). Partial output, if any: tools/review/logs/batch-$N.attempt.md"
    [ $RC -ne 0 ] && exit $RC
    exit 1
  fi
  mv "$ATTEMPT" "$REPORT"
done
echo "All requested batches done. Triage them in docs/reviews/triage.md."
