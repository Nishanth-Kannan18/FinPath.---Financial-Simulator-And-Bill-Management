from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from pathlib import Path
import sqlite3

BASE = Path(__file__).resolve().parent.parent
DB = BASE / "backend" / "finpath.db"

app = FastAPI(
    title="FinPath API",
    description="Financial Decision Simulator",
    version="1.0.0"
)

def connect():
    con = sqlite3.connect(DB)
    con.row_factory = sqlite3.Row
    return con

def setup_database():
    with connect() as con:
        con.execute("""
            CREATE TABLE IF NOT EXISTS simulations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                module TEXT NOT NULL,
                input_data TEXT NOT NULL,
                result REAL NOT NULL,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
        """)

setup_database()

def save_result(module, input_data, result):
    import json
    with connect() as con:
        con.execute(
            "INSERT INTO simulations(module,input_data,result) VALUES(?,?,?)",
            (module, json.dumps(input_data), result)
        )

class BudgetInput(BaseModel):
    income: float = Field(gt=0)
    expenses: float = Field(ge=0)

class InvestmentInput(BaseModel):
    amount: float = Field(gt=0)
    rate: float = Field(ge=0, le=100)
    years: int = Field(gt=0, le=100)

class EMIInput(BaseModel):
    principal: float = Field(gt=0)
    rate: float = Field(ge=0, le=100)
    months: int = Field(gt=0, le=600)

class SavingsInput(BaseModel):
    target: float = Field(gt=0)
    monthly: float = Field(gt=0)
    current: float = Field(ge=0)

@app.get("/api/health")
def health():
    return {"status": "running", "project": "FinPath"}

@app.post("/api/budget/simulate")
def budget(data: BudgetInput):
    balance = data.income - data.expenses
    savings_rate = (balance / data.income) * 100
    result = {
        "income": round(data.income, 2),
        "expenses": round(data.expenses, 2),
        "balance": round(balance, 2),
        "savings_rate": round(savings_rate, 2),
        "status": "Surplus" if balance >= 0 else "Deficit"
    }
    save_result("Budget", data.model_dump(), balance)
    return result

@app.post("/api/investment/simulate")
def investment(data: InvestmentInput):
    future_value = data.amount * (1 + data.rate / 100) ** data.years
    profit = future_value - data.amount
    result = {
        "initial_amount": round(data.amount, 2),
        "future_value": round(future_value, 2),
        "estimated_profit": round(profit, 2),
        "years": data.years,
        "annual_rate": data.rate
    }
    save_result("Investment", data.model_dump(), future_value)
    return result

@app.post("/api/emi/calculate")
def emi(data: EMIInput):
    monthly_rate = data.rate / 12 / 100
    if monthly_rate == 0:
        monthly_emi = data.principal / data.months
    else:
        factor = (1 + monthly_rate) ** data.months
        monthly_emi = (
            data.principal * monthly_rate * factor / (factor - 1)
        )

    total_payment = monthly_emi * data.months
    interest = total_payment - data.principal

    result = {
        "monthly_emi": round(monthly_emi, 2),
        "total_payment": round(total_payment, 2),
        "total_interest": round(interest, 2),
        "principal": round(data.principal, 2)
    }
    save_result("EMI", data.model_dump(), monthly_emi)
    return result

@app.post("/api/savings/goal")
def savings(data: SavingsInput):
    remaining = max(data.target - data.current, 0)
    months = int((remaining + data.monthly - 0.000001) // data.monthly)

    result = {
        "target": round(data.target, 2),
        "current_savings": round(data.current, 2),
        "remaining": round(remaining, 2),
        "monthly_savings": round(data.monthly, 2),
        "months_required": months,
        "years_required": round(months / 12, 2)
    }
    save_result("Savings", data.model_dump(), months)
    return result

@app.get("/api/dashboard")
def dashboard():
    with connect() as con:
        total = con.execute(
            "SELECT COUNT(*) FROM simulations"
        ).fetchone()[0]

        rows = con.execute("""
            SELECT module, COUNT(*) AS count
            FROM simulations
            GROUP BY module
        """).fetchall()

        recent = con.execute("""
            SELECT module, result, created_at
            FROM simulations
            ORDER BY id DESC LIMIT 5
        """).fetchall()

    return {
        "total_simulations": total,
        "module_counts": [dict(row) for row in rows],
        "recent_activity": [dict(row) for row in recent]
    }

# ===================================================================
# Added modules: EMI Tracker and Utility Bills
# (new tables are created in the same finpath.db; old data is not touched)
# ===================================================================
from datetime import date
from fastapi import HTTPException

UTILITY_NAMES = ["electricity", "water", "internet", "gas"]

def setup_bill_tables():
    with connect() as con:
        con.execute("""
            CREATE TABLE IF NOT EXISTS emis (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                amount REAL NOT NULL,
                total_installments INTEGER NOT NULL,
                paid_installments INTEGER NOT NULL DEFAULT 0,
                due_day INTEGER NOT NULL
            )
        """)
        con.execute("""
            CREATE TABLE IF NOT EXISTS utilities (
                name TEXT PRIMARY KEY,
                amount REAL NOT NULL DEFAULT 0,
                due_day INTEGER NOT NULL DEFAULT 10,
                paid INTEGER NOT NULL DEFAULT 0
            )
        """)
        # make sure the four utility rows always exist
        for utility in UTILITY_NAMES:
            con.execute("INSERT OR IGNORE INTO utilities(name) VALUES (?)", (utility,))

setup_bill_tables()

class EmiItemInput(BaseModel):
    name: str = Field(min_length=1)
    amount: float = Field(gt=0)
    total_installments: int = Field(ge=1, le=600)
    paid_installments: int = Field(ge=0)
    due_day: int = Field(ge=1, le=28)

class UtilityBillInput(BaseModel):
    amount: float = Field(ge=0)
    due_day: int = Field(ge=1, le=28)
    paid: bool

def next_due_date(day):
    """Next date on which a bill with this due day falls."""
    today = date.today()
    year, month = today.year, today.month
    if today.day > day:  # this month's date has passed, so use next month
        month += 1
        if month == 13:
            month, year = 1, year + 1
    return date(year, month, day)

def emi_to_dict(row):
    remaining = row["total_installments"] - row["paid_installments"]
    active = remaining > 0
    item = dict(row)
    item["remaining"] = remaining
    item["active"] = active
    item["next_due"] = next_due_date(row["due_day"]).isoformat() if active else None
    return item

def check_paid(data):
    if data.paid_installments > data.total_installments:
        raise HTTPException(status_code=400, detail="Paid installments cannot be more than total installments.")

@app.get("/api/emis")
def list_emis():
    with connect() as con:
        rows = con.execute("SELECT * FROM emis ORDER BY id").fetchall()
    items = [emi_to_dict(r) for r in rows]
    active = [i for i in items if i["active"]]
    return {
        "items": items,
        "monthly_total": round(sum(i["amount"] for i in active), 2),
        "remaining_payable": round(sum(i["amount"] * i["remaining"] for i in active), 2),
        "active_count": len(active),
        "next_due": min((i["next_due"] for i in active), default=None),
    }

@app.post("/api/emis")
def add_emi(data: EmiItemInput):
    check_paid(data)
    with connect() as con:
        con.execute(
            "INSERT INTO emis(name, amount, total_installments, paid_installments, due_day) VALUES (?,?,?,?,?)",
            (data.name, data.amount, data.total_installments, data.paid_installments, data.due_day)
        )
    return {"saved": True}

@app.put("/api/emis/{emi_id}")
def edit_emi(emi_id: int, data: EmiItemInput):
    check_paid(data)
    with connect() as con:
        cur = con.execute(
            "UPDATE emis SET name=?, amount=?, total_installments=?, paid_installments=?, due_day=? WHERE id=?",
            (data.name, data.amount, data.total_installments, data.paid_installments, data.due_day, emi_id)
        )
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="EMI not found.")
    return {"saved": True}

@app.post("/api/emis/{emi_id}/pay")
def pay_emi(emi_id: int):
    """Mark one installment as paid."""
    with connect() as con:
        cur = con.execute(
            "UPDATE emis SET paid_installments = paid_installments + 1 "
            "WHERE id=? AND paid_installments < total_installments",
            (emi_id,)
        )
    if cur.rowcount == 0:
        raise HTTPException(status_code=400, detail="EMI not found or all installments are already paid.")
    return {"saved": True}

@app.delete("/api/emis/{emi_id}")
def delete_emi(emi_id: int):
    with connect() as con:
        cur = con.execute("DELETE FROM emis WHERE id=?", (emi_id,))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="EMI not found.")
    return {"deleted": emi_id}

@app.get("/api/utilities")
def list_utilities():
    with connect() as con:
        rows = con.execute("SELECT * FROM utilities").fetchall()
    by_name = {r["name"]: r for r in rows}
    items = []
    for name in UTILITY_NAMES:
        r = by_name[name]
        items.append({
            "name": name,
            "amount": r["amount"],
            "due_day": r["due_day"],
            "paid": bool(r["paid"]),
            "next_due": next_due_date(r["due_day"]).isoformat(),
        })
    return {
        "items": items,
        "monthly_total": round(sum(i["amount"] for i in items), 2),
        "unpaid_total": round(sum(i["amount"] for i in items if not i["paid"]), 2),
        "paid_count": sum(1 for i in items if i["paid"]),
    }

@app.put("/api/utilities/{name}")
def edit_utility(name: str, data: UtilityBillInput):
    if name not in UTILITY_NAMES:
        raise HTTPException(status_code=404, detail="Utility not found.")
    with connect() as con:
        con.execute(
            "UPDATE utilities SET amount=?, due_day=?, paid=? WHERE name=?",
            (data.amount, data.due_day, 1 if data.paid else 0, name)
        )
    return {"saved": True}

@app.get("/")
def home():
    return FileResponse(BASE / "frontend" / "index.html")

app.mount(
    "/",
    StaticFiles(directory=BASE / "frontend"),
    name="frontend"
)