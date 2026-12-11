# PERFECT KSTUPPL: image prompts

> **Status (10 Dec 2026)**
> - **On the site:** home hero; Kids & Kindergarten, Secondary, Technical & Vocational, University and Graduate & Postgraduate; the link preview image (made from the certificate photo).
> - **Still needed:** Primary & Middle School, Professional & Career Skills, Business & Entrepreneurship, Lifelong Learning. These still show the drawn SVG.
> - **To add one:** save `kstuppl-frontend/public/images/categories/<slug>.jpg` and register it in `PHOTOS` in `src/components/brand/category-scene.tsx`.
> - **Original files:** the full-size PNGs are kept in `kstuppl-frontend/design/source-images/`.

Image prompts for each spot on the site that currently uses a drawn SVG scene. They work with Midjourney, DALL·E / ChatGPT, Ideogram, Adobe Firefly and Leonardo.

## 1. Brand style (applies to every image)

Every image should look like it was taken by the same photographer on the same project.

- **Type:** a real-looking documentary photograph, not an illustration, 3D render or cartoon.
- **Place and people:** contemporary Ethiopia, with real everyday settings and modest everyday clothing. Mix city and town, women and men, young and old.
- **Light and mood:** soft natural daylight. Calm, focused and hopeful. People are busy learning and not posing for the camera.
- **Colours:** mostly warm neutrals, with deep evergreen green and muted gold accents. These match the site's colours (#103D35 evergreen, #0B7165 jade, #D5AE63 gold).
- **Never include:** text, letters, logos, flags, watermarks or brand names. AI tools draw Amharic (Ge'ez) letters wrongly, which looks bad to Ethiopian viewers, so books and screens should be out of focus or show no readable writing.
- **Avoid:** poverty clichés, staged stock smiles, people looking straight at the camera and cluttered backgrounds.
- **Children:** prefer side views, over-the-shoulder shots and hands. Keep children with a parent or teacher.

**Add this style text to the end of every prompt:**

```
editorial documentary photograph, authentic contemporary Ethiopia, soft natural daylight, calm and focused mood, shallow depth of field, 35mm lens, warm neutral tones with deep evergreen green and muted gold accents, modest everyday clothing, candid not posed, photorealistic, high detail, no text, no letters, no logos, no watermark
```

**Negative prompt** (for tools that have a "negative prompt" box):

```
text, letters, writing, logos, watermark, flags, brand names, cartoon, illustration, 3D render, plastic skin, oversaturated colours, looking at camera, posed stock smile, cluttered background, distorted hands, extra fingers, poverty cliché
```

For Midjourney, add the aspect ratio shown with each prompt (for example `--ar 4:3 --style raw`).

---

## 2. Images needed now

These replace the SVG scenes. I'll connect them in the code once the files exist. Each SVG stays as the fallback until its image is added.

### 2.1 Home page hero

- **Where:** home page, the right-hand panel above the "Contents" list
- **File:** `kstuppl-frontend/public/images/home/hero.jpg`
- **Size:** 1600 × 1000 (16:10)

```
A young Ethiopian woman in her twenties studies at a wooden table beside a large window in a bright, simple apartment in Addis Ababa. Her laptop is open and slightly out of focus, a notebook with handwritten notes lies in front of her, and a small traditional coffee cup sits beside it. Morning light falls across the table. She is looking at the screen with quiet focus and holding a pen. Uncluttered background with soft green plants.
```
`--ar 16:10`

### 2.2 Education level images (9)

- **Where:** home page "Education levels" cards (shown at 16:9), each category page (shown at 4:3), and the "Contents" list
- **Folder:** `kstuppl-frontend/public/images/categories/`
- **Size:** 1600 × 1200 (4:3)
- **Framing:** keep the main subject in the centre, because the home page crops the top and bottom.

| # | File name | Education level |
|---|---|---|
| 1 | `kids-and-kindergarten.jpg` | Kids & Kindergarten |
| 2 | `primary-and-middle-school.jpg` | Primary & Middle School |
| 3 | `secondary-education.jpg` | Secondary Education |
| 4 | `technical-and-vocational.jpg` | Technical & Vocational |
| 5 | `university.jpg` | University Education |
| 6 | `graduate-and-postgraduate.jpg` | Graduate & Postgraduate |
| 7 | `professional-and-career-skills.jpg` | Professional & Career Skills |
| 8 | `business-and-entrepreneurship.jpg` | Business & Entrepreneurship |
| 9 | `lifelong-learning.jpg` | Lifelong Learning |

**1. Kids & Kindergarten**
```
Over-the-shoulder view of an Ethiopian mother and her five-year-old child sitting together on a woven mat at home, playing with colourful wooden blocks and counting beads. The mother's hand guides the child's hand. The child's face is not visible. A tablet leans against a cushion nearby with its screen out of focus. Warm afternoon light, cosy and safe.
```
`--ar 4:3`

**2. Primary & Middle School**
```
Two Ethiopian schoolchildren around twelve years old, in simple school uniforms with sweaters, work together on a mathematics worksheet at a shared wooden desk in a bright classroom. One points at the page while the other writes. A tablet lies between them. Seen in soft side profile, candid, a few classmates blurred in the background.
```
`--ar 4:3`

**3. Secondary Education**
```
An Ethiopian teenage student around sixteen prepares for national exams at a desk at home in the early evening. A small stack of textbooks sits beside him, and he writes equations in a notebook under a warm desk lamp. His laptop shows an out-of-focus video lesson. Determined, focused expression, seen from a slight side angle.
```
`--ar 4:3`

**4. Technical & Vocational**
```
A young Ethiopian woman trainee in a technical training workshop wires an electrical panel board. She wears safety glasses and a work coat, and an instructor's hands point to a terminal. There are tools on the bench and natural light from high windows. Practical, skilled and confident, with a clean, organised workshop.
```
`--ar 4:3`

**5. University Education**
```
Three Ethiopian university students sit on wide stone steps outside a campus building between lectures, under purple jacaranda trees in bloom. One explains something on a laptop while the other two lean in, and one holds a notebook. Relaxed and engaged, soft afternoon light, campus architecture blurred behind them.
```
`--ar 4:3`

**6. Graduate & Postgraduate**
```
An Ethiopian postgraduate researcher in her thirties reviews annotated research printouts and a chart on her laptop in a quiet university office lined with bookshelves. Her reading glasses are pushed up and she holds a pencil. A thoughtful, scholarly mood with window light from the side.
```
`--ar 4:3`

**7. Professional & Career Skills**
```
A young Ethiopian professional in a smart casual shirt takes an online course on a laptop, wearing headphones, in a modern co-working space in Addis Ababa. City buildings are softly blurred through a large window. He takes notes on paper beside the laptop. Focused, ambitious, contemporary.
```
`--ar 4:3`

**8. Business & Entrepreneurship**
```
An Ethiopian woman who owns a small shop stands behind her wooden counter, reviewing her sales records on a smartphone and writing in a ledger notebook. Neatly arranged shelves of goods are softly blurred behind her. Capable, organised, proud of her business, with warm daylight from the shop entrance.
```
`--ar 4:3`

**9. Lifelong Learning**
```
An Ethiopian man in his sixties wearing reading glasses and a white cotton gabi shawl learns on a tablet while sitting in a comfortable chair at home. He has a gentle, curious smile and looks at the screen. Potted plants and a window with soft morning light. Calm, dignified, never too old to learn.
```
`--ar 4:3`

### 2.3 Social sharing image

- **What it's for:** the preview picture when someone shares a site link on Telegram, Facebook, LinkedIn or WhatsApp
- **File:** `kstuppl-frontend/src/app/opengraph-image.jpg` (Next.js uses it automatically)
- **Size:** exactly 1200 × 630
- **How to make it:** generate the photo below, then add the logo and one line of text in Canva or Figma. Don't let the AI write the text.

```
Wide horizontal composition. On the right side, a young Ethiopian woman learns on a laptop at a wooden table in soft window light. The left half of the image is calm, empty, deep evergreen-toned background with gentle blur, leaving space for a logo and headline to be added later.
```
`--ar 1200:630`

Then in Canva or Figma: put the white PERFECT KSTUPPL logo at the top left and the headline "Your next chapter starts here." in white below it, with a short gold line between them.

---

## 3. Optional images (later)

| Spot | File | Size | Prompt idea |
|---|---|---|---|
| Teach page header | `public/images/teach/hero.jpg` | 1600 × 900 (16:9) | An Ethiopian teacher in her forties records a lesson at a desk with a laptop and small microphone, a whiteboard blurred behind her |
| Sign-in / register side panel | `public/images/auth/panel.jpg` | 1000 × 1400 (5:7, tall) | Close-up of hands writing notes beside an open laptop and a traditional coffee cup, evergreen-toned, calm |

---

## 4. Keep these as SVG (don't replace them)

- **Logo and favicon:** a logo has to stay sharp at every size and in one exact colour. Keep the SVG.
- **Woven band (tilet) pattern:** a repeating pattern is lighter and sharper as SVG.
- **Default course cover:** the text cover in brand colours is used when an instructor hasn't uploaded an image. Keep it. Instructors should upload their own covers at **1280 × 720 (16:9)**.

---

## 5. After you generate the images

1. Choose the best result for each slot, and check that the hands, faces and objects look right.
2. Resize to the size listed and save as **JPG at about 80% quality**. Each file should be under 400 KB.
3. Save each file at its path above, using exactly the file names shown.
4. Before using AI-made images on a public site, read the licence terms of the tool you used. Free plans often don't allow commercial use.
5. Tell me when the files are in place. I'll switch the pages from the SVG scenes to the photos, using the Next.js `<Image>` component so they load fast on mobile.
