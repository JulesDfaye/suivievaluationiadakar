
import sqlite3,json,sys,os
from http.server import BaseHTTPRequestHandler,HTTPServer
db=sqlite3.connect(":memory:",check_same_thread=False);db.row_factory=sqlite3.Row
db.executescript(open(os.path.join(os.path.dirname(__file__),"..","migrations","0001_init.sql")).read())
def run(sql,params):
    cur=db.execute(sql,params);rows=[dict(r) for r in cur.fetchall()] if cur.description else []
    db.commit();return {"results":rows,"changes":cur.rowcount}
class H(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        try:
            out=[run(x["sql"],x["params"]) for x in b] if self.path=="/batch" else run(b["sql"],b["params"])
        except Exception as e: out={"error":str(e)}
        d=json.dumps(out).encode();self.send_response(200);self.send_header("Content-Length",str(len(d)));self.end_headers();self.wfile.write(d)
HTTPServer(("127.0.0.1",8765),H).serve_forever()
