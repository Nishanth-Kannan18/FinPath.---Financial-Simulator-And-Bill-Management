const API = "";

function showPage(page) {
    document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
    document.querySelectorAll(".nav").forEach(n => n.classList.remove("active"));

    document.getElementById(page).classList.add("active");

    const button = document.querySelector(`[data-page="${page}"]`);
    if (button) button.classList.add("active");

    const titles = {
        dashboard: "Financial Dashboard",
        budget: "Budget Simulator",
        investment: "Investment Simulator",
        emi: "Loan & EMI Simulator",
        savings: "Savings Goal Simulator",
        emitracker: "EMI Tracker",
        utilities: "Utility Bills"
    };

    document.getElementById("page-title").textContent = titles[page];

    // load data for the bill modules when their page is opened
    if (page === "emitracker") loadEmiTracker();
    if (page === "utilities") loadUtilities();
}

document.querySelectorAll(".nav").forEach(button => {
    button.addEventListener("click", () => showPage(button.dataset.page));
});

function money(value) {
    return "₹" + Number(value).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

function showResult(element, items, note = "") {
    element.innerHTML = `
        <div class="result-grid">
            ${items.map(item => `
                <div class="result-item">
                    <small>${item.label}</small>
                    <strong>${item.value}</strong>
                </div>
            `).join("")}
        </div>
        ${note ? `<p class="result-note">${note}</p>` : ""}
    `;
}

async function sendRequest(endpoint, data) {
    const response = await fetch(API + endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data)
    });

    const result = await response.json();

    if (!response.ok) {
        throw new Error(result.detail || result.message || "Something went wrong.");
    }

    return result;
}

function showError(element, error) {
    element.innerHTML = `<p class="result-note" style="color:#c0392b">${error.message}</p>`;
}

// Budget Simulator
let budgetChart;

document.getElementById("budget-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    const output = document.getElementById("budget-result");

    try {
        const result = await sendRequest("/api/budget/simulate", {
            income: Number(document.getElementById("budget-income").value),
            expenses: Number(document.getElementById("budget-expenses").value)
        });

        showResult(output, [
            { label: "Monthly Income", value: money(result.income) },
            { label: "Monthly Expenses", value: money(result.expenses) },
            { label: "Available Balance", value: money(result.balance) },
            { label: "Savings Rate", value: result.savings_rate + "%" }
        ], result.status === "Surplus"
            ? "You have a monthly surplus."
            : "Your expenses are higher than your income.");

        if (budgetChart) budgetChart.destroy();

        budgetChart = new Chart(document.getElementById("budget-chart"), {
            type: "doughnut",
            data: {
                labels: ["Expenses", "Remaining Balance"],
                datasets: [{
                    data: [
                        result.expenses,
                        Math.max(result.balance, 0)
                    ],
                    backgroundColor: ["#ff5a1f", "#dce5ed"],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                plugins: { legend: { position: "bottom" } }
            }
        });

        loadDashboard();
    } catch (error) {
        showError(output, error);
    }
});

// Investment Simulator
document.getElementById("investment-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    const output = document.getElementById("investment-result");

    try {
        const result = await sendRequest("/api/investment/simulate", {
            amount: Number(document.getElementById("investment-amount").value),
            rate: Number(document.getElementById("investment-rate").value),
            years: Number(document.getElementById("investment-years").value)
        });

        showResult(output, [
            { label: "Initial Investment", value: money(result.initial_amount) },
            { label: "Estimated Future Value", value: money(result.future_value) },
            { label: "Estimated Growth", value: money(result.estimated_profit) },
            { label: "Investment Period", value: result.years + " years" }
        ], "Illustrative estimate using annual compounding. Actual returns may differ.");

        loadDashboard();
    } catch (error) {
        showError(output, error);
    }
});

// EMI Simulator
document.getElementById("emi-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    const output = document.getElementById("emi-result");

    try {
        const result = await sendRequest("/api/emi/calculate", {
            principal: Number(document.getElementById("loan-principal").value),
            rate: Number(document.getElementById("loan-rate").value),
            months: Number(document.getElementById("loan-months").value)
        });

        showResult(output, [
            { label: "Monthly EMI", value: money(result.monthly_emi) },
            { label: "Loan Amount", value: money(result.principal) },
            { label: "Total Interest", value: money(result.total_interest) },
            { label: "Total Repayment", value: money(result.total_payment) }
        ], "This is an estimate. Actual lender charges and terms may vary.");

        loadDashboard();
    } catch (error) {
        showError(output, error);
    }
});

// Savings Goal Simulator
document.getElementById("savings-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    const output = document.getElementById("savings-result");

    try {
        const result = await sendRequest("/api/savings/goal", {
            target: Number(document.getElementById("savings-target").value),
            current: Number(document.getElementById("savings-current").value),
            monthly: Number(document.getElementById("savings-monthly").value)
        });

        showResult(output, [
            { label: "Savings Target", value: money(result.target) },
            { label: "Current Savings", value: money(result.current_savings) },
            { label: "Amount Remaining", value: money(result.remaining) },
            { label: "Time Required", value: result.months_required + " months" }
        ], result.remaining === 0
            ? "Congratulations! You have already reached your target."
            : `At this rate, you may reach your goal in approximately ${result.months_required} months.`);

        loadDashboard();
    } catch (error) {
        showError(output, error);
    }
});

// Dashboard statistics
async function loadDashboard() {
    try {
        const response = await fetch("/api/dashboard");

        if (!response.ok) throw new Error("Dashboard could not be loaded.");

        const data = await response.json();

        document.getElementById("total-simulations").textContent =
            data.total_simulations;

        const counts = {};
        data.module_counts.forEach(item => {
            counts[item.module] = item.count;
        });

        document.getElementById("budget-count").textContent = counts.Budget || 0;
        document.getElementById("investment-count").textContent = counts.Investment || 0;
        document.getElementById("emi-count").textContent = counts.EMI || 0;

        const recent = document.getElementById("recent-activity");

        if (data.recent_activity.length === 0) {
            recent.textContent = "No simulations yet. Try one of the tools above.";
        } else {
            recent.innerHTML = data.recent_activity.map(item => `
                <div>
                    <strong>${item.module}</strong> simulation
                    — ${new Date(item.created_at + "Z").toLocaleString()}
                </div>
            `).join("");
        }
    } catch (error) {
        console.error(error);
    }
}

loadDashboard();

// ===================================================================
// EMI Tracker
// ===================================================================
let emiItems = [];   // kept so the Edit button can fill the form

// Stops user text from being treated as HTML
function esc(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
}

function formatDate(iso) {
    return new Date(iso + "T00:00:00").toLocaleDateString("en-IN", {
        day: "2-digit", month: "short", year: "numeric"
    });
}

// One helper for GET, POST, PUT and DELETE calls
async function apiCall(path, method = "GET", body = null) {
    const options = { method: method, headers: { "Content-Type": "application/json" } };
    if (body) options.body = JSON.stringify(body);
    const response = await fetch(API + path, options);
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        throw new Error(typeof result.detail === "string" ? result.detail : "Please check the values you entered.");
    }
    return result;
}

async function loadEmiTracker() {
    try {
        const data = await apiCall("/api/emis");
        emiItems = data.items;

        document.getElementById("et-total").textContent = money(data.monthly_total);
        document.getElementById("et-remaining").textContent = money(data.remaining_payable);
        document.getElementById("et-count").textContent = data.active_count;
        document.getElementById("et-next").textContent = data.next_due ? formatDate(data.next_due) : "-";

        const rows = data.items.map(e => {
            const percent = (e.paid_installments / e.total_installments) * 100;
            const status = e.active
                ? `${e.remaining} of ${e.total_installments} left`
                : `<span class="tag good">Completed</span>`;
            const payButton = e.active
                ? `<button class="link-btn" onclick="payEmi(${e.id})">Mark installment paid</button>`
                : "";
            return `
                <tr>
                    <td>${esc(e.name)}</td>
                    <td>${money(e.amount)}</td>
                    <td>${status}<div class="progress"><div style="width:${percent}%"></div></div></td>
                    <td>${e.active ? formatDate(e.next_due) : "-"}</td>
                    <td class="actions">
                        ${payButton}
                        <button class="link-btn" onclick="editEmi(${e.id})">Edit</button>
                        <button class="link-btn danger" onclick="deleteEmi(${e.id})">Delete</button>
                    </td>
                </tr>`;
        }).join("");

        document.getElementById("et-body").innerHTML =
            rows || `<tr><td colspan="5" class="empty-row">No EMIs yet. Add one above.</td></tr>`;
    } catch (error) {
        alert(error.message);
    }
}

function resetEmiForm() {
    document.getElementById("et-form").reset();
    document.getElementById("et-id").value = "";
    document.getElementById("et-form-title").textContent = "Add EMI";
    document.getElementById("et-submit").textContent = "Add EMI";
    document.getElementById("et-cancel").classList.add("hidden");
}

document.getElementById("et-form").addEventListener("submit", async (e) => {
    e.preventDefault();

    const id = document.getElementById("et-id").value;
    const body = {
        name: document.getElementById("et-name").value,
        amount: Number(document.getElementById("et-amount").value),
        total_installments: Number(document.getElementById("et-total-inst").value),
        paid_installments: Number(document.getElementById("et-paid-inst").value),
        due_day: Number(document.getElementById("et-due-day").value)
    };

    try {
        if (id) await apiCall("/api/emis/" + id, "PUT", body);   // editing
        else await apiCall("/api/emis", "POST", body);           // adding
        resetEmiForm();
        loadEmiTracker();
    } catch (error) {
        alert(error.message);
    }
});

document.getElementById("et-cancel").addEventListener("click", resetEmiForm);

function editEmi(id) {
    const e = emiItems.find(item => item.id === id);
    document.getElementById("et-id").value = e.id;
    document.getElementById("et-name").value = e.name;
    document.getElementById("et-amount").value = e.amount;
    document.getElementById("et-total-inst").value = e.total_installments;
    document.getElementById("et-paid-inst").value = e.paid_installments;
    document.getElementById("et-due-day").value = e.due_day;
    document.getElementById("et-form-title").textContent = "Edit EMI";
    document.getElementById("et-submit").textContent = "Update EMI";
    document.getElementById("et-cancel").classList.remove("hidden");
    document.getElementById("et-form").scrollIntoView({ behavior: "smooth", block: "center" });
}

async function payEmi(id) {
    try {
        await apiCall(`/api/emis/${id}/pay`, "POST");
        loadEmiTracker();
    } catch (error) {
        alert(error.message);
    }
}

async function deleteEmi(id) {
    if (!confirm("Delete this EMI?")) return;
    try {
        await apiCall("/api/emis/" + id, "DELETE");
        loadEmiTracker();
    } catch (error) {
        alert(error.message);
    }
}

// ===================================================================
// Utility Bills
// ===================================================================
const UTILITY_TITLES = {
    electricity: "Electricity",
    water: "Water",
    internet: "Internet",
    gas: "Gas"
};

async function loadUtilities() {
    try {
        const data = await apiCall("/api/utilities");

        document.getElementById("ut-total").textContent = money(data.monthly_total);
        document.getElementById("ut-unpaid").textContent = money(data.unpaid_total);
        document.getElementById("ut-paid").textContent = data.paid_count + " of " + data.items.length;

        // one card for each utility
        document.getElementById("ut-grid").innerHTML = data.items.map(u => `
            <form class="util-card" data-name="${u.name}">
                <h3>${UTILITY_TITLES[u.name]}</h3>
                <p class="util-meta">
                    Next due: ${formatDate(u.next_due)}
                    <span class="tag ${u.paid ? "good" : ""}">${u.paid ? "Paid" : "Not paid"}</span>
                </p>
                <label>Monthly Amount (₹)</label>
                <input name="amount" type="number" min="0" step="0.01" value="${u.amount}" required>
                <label>Due Day of Month (1 to 28)</label>
                <input name="due_day" type="number" min="1" max="28" value="${u.due_day}" required>
                <label class="check-label"><input name="paid" type="checkbox" ${u.paid ? "checked" : ""}> Paid this month</label>
                <button class="primary inline" type="submit">Save</button>
            </form>
        `).join("");

        // save button of each card
        document.querySelectorAll(".util-card").forEach(form => {
            form.addEventListener("submit", async (e) => {
                e.preventDefault();
                try {
                    await apiCall("/api/utilities/" + form.dataset.name, "PUT", {
                        amount: Number(form.elements["amount"].value),
                        due_day: Number(form.elements["due_day"].value),
                        paid: form.elements["paid"].checked
                    });
                    loadUtilities();
                } catch (error) {
                    alert(error.message);
                }
            });
        });
    } catch (error) {
        alert(error.message);
    }
}
