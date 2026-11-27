# Sector image library (CNT-04)

The illustrative image in each feed post ("صورة توضيحية" in the design) comes from here. Each main sector has its own folder with 3 to 5 images; the program rotates them so an image never comes twice in a row while its sector has another (`src/tenders/render/sector-images.ts`). The site's 39 sectors are grouped into the 13 main sectors below in `IMAGE_GROUPS`; a tender with no sector, or one the map does not know, takes the `general` images.

`npm run images:check` lists what is missing or wrong.

## Files

- One folder per main sector, named as below; any file name (`assets/sectors/construction/tower-cranes.jpg`). The program takes them in name order.
- `.jpg`, `.png` or `.webp`, at most 1 MB each. Save a large PNG as JPEG (quality about 85).
- Landscape 3:2, 1536×1024 (the size image tools give for landscape).
- Made once, by an AI image tool whose terms allow commercial use, or stock with a commercial licence. Nothing with a real company's logo, a brand, a readable sign or a recognizable face.
- The supervisor approves every image before it is committed.

## The style (the same for every image)

Add this to every prompt:

> Photorealistic editorial photograph, landscape 3:2. Natural daylight, clean and uncluttered composition, a calm professional mood. Cool tones with navy blue and white accents. Set in Egypt. No text, no letters, no numbers, no logos, no watermarks, no brand names, no flags. People, if any, seen from behind or at a distance, faces not recognizable.

## Prompts per main sector

Make 3 to 5 images per folder, one prompt each.

| Folder | Sectors | Scenes |
|---|---|---|
| `construction` | التشييد و البناء · المقاولات العامة و التوريدات · الطرق وخدمات الطرق | A building under construction with tower cranes at sunrise; workers in helmets and vests on concrete formwork, seen from behind; an asphalt paver laying a new road; a construction site with stacked steel rebar and scaffolding; an engineer's hands over blueprints on a site table |
| `water` | شبكات المياة و الصرف · مواسير ومحابس و طلمبات | Large blue water pipes laid in a trench; a water treatment plant with round basins from above; rows of industrial valves and pumps in a pump station; stacked HDPE pipes in a yard |
| `energy` | الكهرباء و الطاقة · توريدات و مقاولات كهروميكانيكا · تبريد وتكييف · مصاعد وسلالم متحركة · قطاع البترول ومشتقاتة | A solar farm in the desert; high-voltage power lines and a substation; an electrical control panel with neat cabling; rooftop air conditioning units; a modern elevator lobby; an oil refinery's pipes at dusk |
| `technology` | اجهزة حاساب و برمجيات · تكنولوجيا و اتصالات | A server room with blue lights; a laptop and monitors with abstract code-like light, no readable text; network cables in a patch panel; a telecom tower against the sky |
| `medical` | القطاع الطبي و العلمي | A clean hospital corridor; medical equipment in an operating room; laboratory glassware and a microscope; boxes of medical supplies on shelves |
| `industry` | الصناعة و الانتاج · ماكينات ومستلزمات ورش ومصانع · مواد خام ومعادن · كيماويات و منتجات بلاستيكية · اجهزة هيدروليك ومعدات ثقيلة | A factory production line; a CNC machine cutting metal with sparks; stacked steel coils in a warehouse; a yellow excavator and heavy machinery; blue chemical drums in a plant |
| `transport` | وسائل النقل و انتقال · نقل و شحن و تخليص جمركي · معدات بحرية وخدمات مواني | A fleet of white buses parked in a row; a container port with cranes and ships; trucks on a desert highway; a warehouse with forklifts and pallets |
| `security` | الامن الصناعي · خدمات امنية و تأمين | Safety helmets, vests and gloves on a table; a CCTV camera on a building wall; a fire extinguisher and safety signs without text; a security control room with monitors |
| `facilities` | استغلال و ادارة منشئات · النظافة و شئون البيئة | A modern office building's clean lobby; a cleaning team's cart in a corridor; street sweeping in an Egyptian city at dawn; recycling bins in a row |
| `agriculture` | الزراعة و المسطحات الخضراء · الثروة الحيوانية و مستلزماتها · توريدات غذائية | Green fields with irrigation in the Nile Delta; a landscaped park with lawns and palm trees; cattle on a farm; sacks and boxes of food supplies in a clean warehouse |
| `supplies` | توريدات عمومية · كتب و ادوات مكتبية · اثاث و التجهيزات · ملابس و مفروشات · الديكور و المنزل و المطبخ · اجهزة رياضية والعاب ترفيهية | Neatly stacked cardboard boxes in a supply warehouse; office supplies and books on a desk; a furnished modern office; folded textiles and uniforms; a fitted modern kitchen; gym equipment in a bright hall |
| `services` | مكاتب استشارية وموارد بشرية · خدمات مالية وبنوك · فنون ودعاية واعلان · سياحة و رحلات | A meeting room with people around a table, seen from behind; a bank's modern interior; a design studio with a large screen and colour swatches; the pyramids of Giza at golden hour |
| `auctions` | مزادات وقيد موردين | A row of used vehicles in a lot; an auction hall with numbered paddles, numbers not readable; a warehouse of assets with tags; a handshake over a desk with documents |
| `general` | No sector, or one the map does not know | A modern government building's facade; a handshake over a signed document; an Egyptian city skyline at dusk; a desk with a pen, folders and a laptop |
