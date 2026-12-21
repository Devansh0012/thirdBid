// One local operator, one persistent ledger, shared by all runs and worktrees.
// Each UPDATE is one atomic SQLite write. A crash leaves the maximum debit.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { validDebit, type Ledger } from "../src/server/ai/budget";

export function evalLedger(ceiling:number, directory=join(homedir(),".local","state","quotient")):Ledger {
  if (!(ceiling>0 && ceiling<=10)) throw Error("Evaluation budget must be at most $10");
  const cap=Math.floor(ceiling*1e9);
  mkdirSync(directory,{recursive:true,mode:0o700});
  const path=join(directory,"cycle2-evaluation.sqlite");
  function debit(delta:number) {
    const sql=new DatabaseSync(path);
    try {
      sql.exec(`PRAGMA busy_timeout=5000;
        CREATE TABLE IF NOT EXISTS ledger(id INTEGER PRIMARY KEY CHECK(id=1), debited INTEGER NOT NULL CHECK(debited BETWEEN 0 AND 10000000000)) STRICT;
        INSERT OR IGNORE INTO ledger VALUES(1,0);`);
      const updated=sql.prepare("UPDATE ledger SET debited=debited+? WHERE id=1 AND (?<=0 OR debited+?<=?)").run(delta,delta,delta,cap);
      if (updated.changes!==1) throw Error("Evaluation budget exhausted");
    } finally { sql.close(); }
  }
  return {async reserve(nano:number){
    validDebit(nano,cap);
    debit(nano);
    let settled=false;
    return async actual=>{
      validDebit(actual,nano);
      if(settled) throw Error("Already settled");
      settled=true;
      debit(actual-nano);
    };
  }};
}
