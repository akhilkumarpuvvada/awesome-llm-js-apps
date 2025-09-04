if (typeof File === "undefined") {
  global.File = class File extends Blob {
    constructor(chunks, name, options = {}) {
      super(chunks, options);
      this.name = name;
      this.lastModified = options.lastModified || Date.now();
    }
  };
}
const express = require("express");
const puppeteer = require("puppeteer");
const cheerio = require("cheerio");
const dotenv = require("dotenv");
const OpenAI = require("openai");
const path = require("path");

dotenv.config();

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// setup view engine
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

// scrape with puppeteer + cheerio
async function scrapeWebsite(url) {
  const browser = await puppeteer.launch({ headless: true });
  const page = await browser.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded" });

  const html = await page.content();
  await browser.close();

  const $ = cheerio.load(html);
  
  const text = $("body").text().replace(/\s+/g, " ").trim();
  
  return text.slice(0, 5000);
}

// summarize with OpenAI
async function askOpenAI(prompt, context) {
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: "You are a helpful web scraping assistant." },
      {
        role: "user",
        content: `Here is scraped content:\n${context}\n\nUser wants: ${prompt}`,
      },
    ],
    temperature: 0,
  });

  return response.choices[0].message.content;
}

// frontend form
app.get("/", (req, res) => {
  res.render("index", { result: null });
});

// handle scrape request
app.post("/scrape", async (req, res) => {
  try {
    const { url, query } = req.body;
    const scrapedText = await scrapeWebsite(url);
    const summary = await askOpenAI(query, scrapedText);
    res.render("index", { result: summary });
  } catch (err) {
    console.error(err);
    res.render("index", { result: "❌ Error: " + err.message });
  }
});

app.listen(3000, () => {
  console.log("🚀 Web Scraper AI running at http://localhost:3000");
});
