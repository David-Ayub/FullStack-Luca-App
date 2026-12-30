import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { createClient } from "@supabase/supabase-js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY);
const JWT_SECRET = process.env.JWT_SECRET || "luca_dev_secret";

// Middleware de autenticación
const auth = (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "No autorizado" });
  try {
    req.family = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Sesión inválida o expirada" });
  }
};

// Salud del servidor (útil para Render)
app.get("/api/health", (_, res) => res.json({ status: "ok", service: "LUCA API" }));

// Registro de familia
app.post("/api/auth/register", async (req, res) => {
  try {
    const { lastNames, username, password, salary = 0, otherIncome = 0, budgetTotal = 0, savingsGoal = 0 } = req.body;
    const cleanUser = String(username || "").trim().toLowerCase();

    const { data: exists } = await supabase.from("families").select("id").eq("username", cleanUser).maybeSingle();
    if (exists) return res.status(400).json({ error: "Ese usuario ya existe. Elijan otro." });

    const passwordHash = await bcrypt.hash(password, 10);
    const { data: family, error } = await supabase
      .from("families")
      .insert([{ last_names: lastNames, username: cleanUser, password_hash: passwordHash }])
      .select("id, last_names, username")
      .single();
    if (error) throw error;

    const today = new Date().toISOString().slice(0, 10);
    const movements = [];
    if (salary > 0) movements.push({ family_id: family.id, type: "ingreso", title: "Sueldo familiar", category: "Salario", date: today, amount: salary, description: "Sueldo mensual inicial" });
    if (otherIncome > 0) movements.push({ family_id: family.id, type: "ingreso", title: "Otros ingresos familiares", category: "Otros", date: today, amount: otherIncome, description: "Otros ingresos iniciales" });
    if (movements.length) await supabase.from("movements").insert(movements);

    if (budgetTotal > 0) {
      const budgets = [
        { family_id: family.id, category: "Vivienda", amount: Math.round(budgetTotal * 0.35) },
        { family_id: family.id, category: "Alimentación", amount: Math.round(budgetTotal * 0.25) },
        { family_id: family.id, category: "Servicios", amount: Math.round(budgetTotal * 0.12) },
        { family_id: family.id, category: "Transporte", amount: Math.round(budgetTotal * 0.10) },
        { family_id: family.id, category: "Salud", amount: Math.round(budgetTotal * 0.08) },
        { family_id: family.id, category: "Otros", amount: Math.max(0, budgetTotal - Math.round(budgetTotal * 0.90)) }
      ];
      await supabase.from("budgets").insert(budgets);
    }

    if (savingsGoal > 0) {
      await supabase.from("goals").insert([{ family_id: family.id, title: "Meta de ahorro mensual", icon: "◎", saved: 0, target: savingsGoal, color: "#5bdcb4" }]);
    }

    const token = jwt.sign({ id: family.id, lastNames: family.last_names, username: family.username }, JWT_SECRET, { expiresIn: "7d" });
    res.status(201).json({ token, family: { id: family.id, lastNames: family.last_names, username: family.username } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Inicio de sesión
app.post("/api/auth/login", async (req, res) => {
  try {
    const cleanUser = String(req.body.username || "").trim().toLowerCase();
    const { data: family } = await supabase.from("families").select("*").eq("username", cleanUser).maybeSingle();
    if (!family) return res.status(401).json({ error: "No encontramos esa cuenta." });

    const valid = await bcrypt.compare(req.body.password || "", family.password_hash);
    if (!valid) return res.status(401).json({ error: "La contraseña no coincide." });

    const token = jwt.sign({ id: family.id, lastNames: family.last_names, username: family.username }, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, family: { id: family.id, lastNames: family.last_names, username: family.username } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Obtener todo el estado de la familia
app.get("/api/state", auth, async (req, res) => {
  const fid = req.family.id;
  const [m, b, f, g] = await Promise.all([
    supabase.from("movements").select("*").eq("family_id", fid).order("date", { ascending: false }),
    supabase.from("budgets").select("*").eq("family_id", fid),
    supabase.from("bills").select("*").eq("family_id", fid).order("due", { ascending: true }),
    supabase.from("goals").select("*").eq("family_id", fid)
  ]);
  res.json({
    movements: m.data || [],
    budgets: b.data || [],
    bills: f.data || [],
    goals: g.data || []
  });
});

// Rutas CRUD genéricas para movements, budgets, bills y goals
const resources = ["movements", "budgets", "bills", "goals"];
resources.forEach(table => {
  app.post(`/api/${table}`, auth, async (req, res) => {
    const { data, error } = await supabase.from(table).insert([{ ...req.body, family_id: req.family.id }]).select().single();
    if (error) return res.status(400).json({ error: error.message });
    res.status(201).json(data);
  });

  app.put(`/api/${table}/:id`, auth, async (req, res) => {
    const { data, error } = await supabase.from(table).update(req.body).eq("id", req.params.id).eq("family_id", req.family.id).select().single();
    if (error) return res.status(400).json({ error: error.message });
    res.json(data);
  });

  app.delete(`/api/${table}/:id`, auth, async (req, res) => {
    const { error } = await supabase.from(table).delete().eq("id", req.params.id).eq("family_id", req.family.id);
    if (error) return res.status(400).json({ error: error.message });
    res.json({ deleted: true });
  });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`LUCA API corriendo en puerto ${PORT}`));