const express = require("express");
const bodyParser = require("body-parser");
const dotenv = require("dotenv");
const axios = require("axios");
const { OpenAI } = require("openai");
const { ElevenLabsClient } = require("elevenlabs");
const fs = require("fs");
const path = require("path");

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

app.set("view engine", "ejs");
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static("public"));

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
const elevenlabs = new ElevenLabsClient({
  apiKey: process.env.ELEVENLABS_API_KEY,
});

app.get("/", (req, res) => {
  res.render("index", { audioFile: null, error: null });
});

app.post("/generate", async (req, res) => {
  const { blogUrl } = req.body;

  try {
    const scrapeResponse = await axios.post(
      "https://api.firecrawl.dev/v0/scrape",
      { url: blogUrl, formats: ["markdown"] },
      {
        headers: {
          Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`,
          "Content-Type": "application/json",
        },
      }
    );

    const blogContent = scrapeResponse.data?.data?.content || "";
    console.log(blogContent, "akh")
    if (!blogContent) throw new Error("No content scraped from blog.");

    const summaryResponse = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content:
            "Summarize blogs into engaging podcast scripts under 1000 characters.",
        },
        { role: "user", content: blogContent },
      ],
    });

    const summary = summaryResponse.choices[0].message.content.trim();
console.log(summary, "summary")    

const audioDir = path.join(process.cwd(), "audio");
if (!fs.existsSync(audioDir)) fs.mkdirSync(audioDir);

const audioFile = path.join(audioDir, `podcast_${Date.now()}.mp3`);

const audioStream = await elevenlabs.generate({
  voice: "21m00Tcm4TlvDq8ikWAM",
  model_id: "eleven_multilingual_v2",
  text: summary,
});

const chunks = [];
for await (const chunk of audioStream) {
  chunks.push(chunk);
}
const audioBuffer = Buffer.concat(chunks);

fs.writeFileSync(audioFile, audioBuffer);



    res.render("index", {
      audioFile: `/audio/${path.basename(audioFile)}`,
      error: null,
    });
  } catch (err) {
    console.error("Error generating podcast:", err.response?.data || err.message);
    res.render("index", { audioFile: null, error: err.message });
  }
});

app.use("/audio", express.static(path.join(process.cwd(), "audio")));

app.listen(PORT, () => {
  console.log(`🚀 Server running at http://localhost:${PORT}`);
});
