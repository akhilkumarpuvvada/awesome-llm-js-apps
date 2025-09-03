const express = require("express");
const multer = require("multer");
const fs = require("fs");
const dotenv = require("dotenv");
const xlsx = require("xlsx");
const duckdb = require("duckdb");
const OpenAI = require("openai");
const path = require("path");
dotenv.config();

const app = express();
const upload = multer({ dest: "uploads/" });

// OpenAI client (⚠️ safer: set API key as environment variable)
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// DuckDB connection (persistent, survives restarts)
const db = new duckdb.Database("mydata.db");

app.use(express.json());

// Serve static UI
app.use(express.static(path.join(__dirname, "public")));

// Health check
app.get("/", (req, res) => {
  res.send("📊 Data Analyst Agent running...");
});

// Helper: preprocess CSV/Excel into DuckDB
async function preprocessAndSave(filePath, originalName) {
  let tempCSV = "uploads/preprocessed.csv";

  if (originalName.endsWith(".csv")) {
    fs.copyFileSync(filePath, tempCSV);
  } else if (originalName.endsWith(".xlsx")) {
    const workbook = xlsx.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const csvData = xlsx.utils.sheet_to_csv(workbook.Sheets[sheetName]);
    fs.writeFileSync(tempCSV, csvData);
  } else {
    throw new Error("Unsupported file format");
  }

  // Register table in DuckDB
  const conn = db.connect();
  await new Promise((resolve, reject) => {
    conn.run(
      `CREATE OR REPLACE TABLE uploaded_data AS 
       SELECT * FROM read_csv_auto('${tempCSV}')`,
      (err) => (err ? reject(err) : resolve())
    );
  });

  return tempCSV;
}

// Upload endpoint
app.post("/upload", upload.single("file"), async (req, res) => {
  try {
    const { path: filePath, originalname } = req.file;
    await preprocessAndSave(filePath, originalname);
    res.json({ message: "File uploaded and processed!" });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// Query endpoint
app.post("/query", async (req, res) => {
  try {
    const { question } = req.body;
    const conn = db.connect();

    // Fetch schema from DuckDB
    const schemaRows = await new Promise((resolve, reject) => {
      conn.all("PRAGMA table_info(uploaded_data);", (err, rows) =>
        err ? reject(err) : resolve(rows)
      );
    });
    // Convert schema to readable text
    const schema = schemaRows
      .map((col) => `- ${col.name} (${col.type})`)
      .join("\n");
    // Ask OpenAI to generate SQL with schema context
    const prompt = `
You are an expert SQL analyst.
Here is the schema of the table 'uploaded_data':

${schema}

Generate an SQL query to answer:
"${question}"

If the question mentions columns or concepts not in the schema, politely point that out.
Return only SQL in \`\`\`sql \`\`\`.
    `;

    const completion = await openai.chat.completions.create({
      model: "gpt-4",
      messages: [{ role: "system", content: prompt }],
    });

    const sqlMatch =
      completion.choices[0].message.content.match(/```sql([\s\S]*?)```/);
    const sql = sqlMatch ? sqlMatch[1].trim() : null;

    if (!sql) {
      return res.json({ error: "Could not extract SQL" });
    }

    // Execute SQL in DuckDB
    let result = await new Promise((resolve, reject) => {
      conn.all(sql, (err, rows) => (err ? reject(err) : resolve(rows)));
    });

    // Fix: convert BigInt values to numbers
    result = result.map((row) => {
      for (let key in row) {
        if (typeof row[key] === "bigint") {
          row[key] = Number(row[key]);
        }
      }
      return row;
    });

    res.json({ sql, result });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: e.message });
  }
});

// Start server
app.listen(3000, () => {
  console.log("✅ Server running at http://localhost:3000");
});
