// 追加アイテム100個の絵（2026-12）。__ID__ は表示するときに一意のIDに置きかえる
// ここに書いた絵だけ表示する（データベースの値をそのまま絵にしない）
export const EXTRA_SKINS = {
 "skin_snowman": {
  "colors": [
   "#FFFFFF",
   "#CFE0EE"
  ],
  "background": "#BFE3FF",
  "frame": "#7FB2D9",
  "scenery": "<g fill=\"#fff\" opacity=\".9\"><circle cx=\"14\" cy=\"26\" r=\"1.8\"/><circle cx=\"84\" cy=\"22\" r=\"2\"/><circle cx=\"88\" cy=\"64\" r=\"1.6\"/><circle cx=\"12\" cy=\"68\" r=\"1.6\"/><circle cx=\"28\" cy=\"88\" r=\"1.4\"/><circle cx=\"72\" cy=\"90\" r=\"1.8\"/></g>",
  "outfit": "<rect x=\"38\" y=\"12\" width=\"24\" height=\"16\" rx=\"2\" fill=\"#2B2118\"/><rect x=\"32\" y=\"26\" width=\"36\" height=\"5\" rx=\"2.5\" fill=\"#2B2118\"/><path d=\"M50 60 L64 63 L50 65Z\" fill=\"#FF8A3D\"/><path d=\"M26 76 Q50 88 74 76 L76 82 Q50 94 24 82Z\" fill=\"#E5484D\"/>"
 },
 "skin_strawberry": {
  "colors": [
   "#FF8A99",
   "#D61F3A"
  ],
  "background": "#FFF0F3",
  "frame": "#4CAF50",
  "scenery": "<g fill=\"#FFB0BE\"><circle cx=\"16\" cy=\"28\" r=\"3\"/><circle cx=\"84\" cy=\"74\" r=\"3\"/><circle cx=\"82\" cy=\"24\" r=\"2\"/></g>",
  "outfit": "<g fill=\"#4CAF50\"><path d=\"M50 30 L40 22 L46 30 L32 28 L44 34 Z\"/><path d=\"M50 30 L60 22 L54 30 L68 28 L56 34 Z\"/><rect x=\"48\" y=\"18\" width=\"4\" height=\"12\" rx=\"2\"/></g><g fill=\"#FFF3B0\"><ellipse cx=\"30\" cy=\"48\" rx=\"1.3\" ry=\"2\"/><ellipse cx=\"70\" cy=\"48\" rx=\"1.3\" ry=\"2\"/><ellipse cx=\"28\" cy=\"72\" rx=\"1.3\" ry=\"2\"/><ellipse cx=\"72\" cy=\"72\" rx=\"1.3\" ry=\"2\"/><ellipse cx=\"40\" cy=\"80\" rx=\"1.3\" ry=\"2\"/><ellipse cx=\"60\" cy=\"80\" rx=\"1.3\" ry=\"2\"/><ellipse cx=\"50\" cy=\"44\" rx=\"1.3\" ry=\"2\"/></g>"
 },
 "skin_melonsoda": {
  "colors": [
   "#B6FF9E",
   "#2FBF4A"
  ],
  "background": "#E6FFF1",
  "frame": "#FF4D6D",
  "scenery": "<g fill=\"none\" stroke=\"#7FE3A0\" stroke-width=\"1.5\"><circle cx=\"16\" cy=\"30\" r=\"4\"/><circle cx=\"84\" cy=\"66\" r=\"5\"/><circle cx=\"22\" cy=\"78\" r=\"3\"/><circle cx=\"80\" cy=\"24\" r=\"3\"/></g>",
  "outfit": "<path d=\"M66 8 L58 34\" stroke=\"#FF4D6D\" stroke-width=\"4\" stroke-linecap=\"round\"/><circle cx=\"44\" cy=\"26\" r=\"6\" fill=\"#E5203A\"/><path d=\"M44 20 Q46 12 52 10\" stroke=\"#3E7B2E\" stroke-width=\"1.6\" fill=\"none\"/><circle cx=\"42\" cy=\"24\" r=\"1.6\" fill=\"#fff\" opacity=\".7\"/>"
 },
 "skin_pumpkin": {
  "colors": [
   "#FFB347",
   "#E06A00"
  ],
  "background": "#3B2357",
  "frame": "#FF8A00",
  "scenery": "<circle cx=\"80\" cy=\"20\" r=\"7\" fill=\"#FFF3B0\"/><path d=\"M12 30 q4 -4 8 0 q4 -4 8 0 q-4 2 -8 6 q-4 -4 -8 -6z\" fill=\"#1A1028\"/>",
  "outfit": "<path d=\"M48 28 Q46 18 54 14\" stroke=\"#3E7B2E\" stroke-width=\"4\" fill=\"none\" stroke-linecap=\"round\"/><g fill=\"none\" stroke=\"#B34A00\" stroke-width=\"1.4\" opacity=\".45\"><path d=\"M36 30 Q28 56 36 84\"/><path d=\"M64 30 Q72 56 64 84\"/></g>"
 },
 "skin_santa": {
  "colors": [
   "#FFD9C9",
   "#FFB49A"
  ],
  "background": "#C8102E",
  "frame": "#FFFFFF",
  "scenery": "<g fill=\"#fff\" opacity=\".9\"><circle cx=\"14\" cy=\"26\" r=\"1.8\"/><circle cx=\"84\" cy=\"22\" r=\"2\"/><circle cx=\"88\" cy=\"64\" r=\"1.6\"/><circle cx=\"12\" cy=\"68\" r=\"1.6\"/><circle cx=\"28\" cy=\"88\" r=\"1.4\"/><circle cx=\"72\" cy=\"90\" r=\"1.8\"/></g>",
  "outfit": "<path d=\"M22 40 Q26 14 52 12 Q76 12 86 32 L78 36 Q66 22 54 24 Q40 26 40 40Z\" fill=\"#D92B3A\"/><rect x=\"18\" y=\"35\" width=\"64\" height=\"9\" rx=\"4.5\" fill=\"#fff\"/><circle cx=\"84\" cy=\"33\" r=\"6\" fill=\"#fff\"/><path d=\"M28 68 Q30 92 50 92 Q70 92 72 68 Q64 74 58 70 Q50 76 42 70 Q36 74 28 68Z\" fill=\"#fff\" stroke=\"#E5E5E5\" stroke-width=\"1\"/>"
 },
 "skin_reindeer": {
  "colors": [
   "#C98A5A",
   "#8A5A33"
  ],
  "background": "#E8F5E9",
  "frame": "#C8102E",
  "scenery": "<g fill=\"#2E8B57\"><ellipse cx=\"16\" cy=\"30\" rx=\"5\" ry=\"2.6\" transform=\"rotate(30 16 30)\"/><ellipse cx=\"84\" cy=\"72\" rx=\"5\" ry=\"2.6\" transform=\"rotate(-30 84 72)\"/></g><g fill=\"#E5484D\"><circle cx=\"20\" cy=\"33\" r=\"1.8\"/><circle cx=\"80\" cy=\"76\" r=\"1.8\"/></g>",
  "outfit": "<g stroke=\"#6B4423\" stroke-width=\"3.4\" fill=\"none\" stroke-linecap=\"round\"><path d=\"M36 30 Q30 18 24 10M30 20 Q22 18 18 20M32 24 Q36 14 40 10\"/><path d=\"M64 30 Q70 18 76 10M70 20 Q78 18 82 20M68 24 Q64 14 60 10\"/></g><circle cx=\"50\" cy=\"63\" r=\"5\" fill=\"#E5203A\"/><circle cx=\"48.5\" cy=\"61.5\" r=\"1.4\" fill=\"#fff\" opacity=\".7\"/>"
 },
 "skin_ninja": {
  "colors": [
   "#FFD9B8",
   "#F2B48A"
  ],
  "background": "#2B2B3A",
  "frame": "#555B6E",
  "scenery": "<g fill=\"#8C93A8\"><path d=\"M0 -6 L1.6 -1.6 6 0 1.6 1.6 0 6 -1.6 1.6 -6 0 -1.6 -1.6Z\" transform=\"translate(16 28) scale(1)\"/><path d=\"M0 -6 L1.6 -1.6 6 0 1.6 1.6 0 6 -1.6 1.6 -6 0 -1.6 -1.6Z\" transform=\"translate(84 72) scale(1)\"/><path d=\"M0 -6 L1.6 -1.6 6 0 1.6 1.6 0 6 -1.6 1.6 -6 0 -1.6 -1.6Z\" transform=\"translate(82 24) scale(1)\"/></g>",
  "outfit": "<path d=\"M20 60 Q22 90 50 90 Q78 90 80 60 Z\" fill=\"#23263A\"/><path d=\"M21 44 Q50 34 79 44 L79 50 Q50 40 21 50Z\" fill=\"#23263A\"/><path d=\"M78 46 L92 40 M78 48 L90 54\" stroke=\"#23263A\" stroke-width=\"4\" stroke-linecap=\"round\"/>"
 },
 "skin_astronaut": {
  "colors": [
   "#FFE0C2",
   "#F7C59F"
  ],
  "background": "#0B1D51",
  "frame": "#DDE3EA",
  "scenery": "<g fill=\"#fff\"><circle cx=\"14\" cy=\"24\" r=\"1.4\"/><circle cx=\"86\" cy=\"80\" r=\"1.2\"/><circle cx=\"20\" cy=\"84\" r=\"1\"/></g><circle cx=\"82\" cy=\"22\" r=\"7\" fill=\"#FFB86B\"/>",
  "outfit": "<circle cx=\"50\" cy=\"56\" r=\"35\" fill=\"#fff\" fill-opacity=\".12\" stroke=\"#DDE3EA\" stroke-width=\"4\"/><path d=\"M30 36 Q40 26 52 26\" stroke=\"#fff\" stroke-width=\"3\" fill=\"none\" opacity=\".6\" stroke-linecap=\"round\"/><path d=\"M50 21 V10\" stroke=\"#DDE3EA\" stroke-width=\"2.4\"/><circle cx=\"50\" cy=\"9\" r=\"3\" fill=\"#E5484D\"/>"
 },
 "skin_yozakura": {
  "colors": [
   "#FFD1E3",
   "#FF86B3"
  ],
  "background": "#1E1B3A",
  "frame": "#FFB0C8",
  "scenery": "<circle cx=\"80\" cy=\"20\" r=\"8\" fill=\"#FFF3B0\"/><g fill=\"#FFB0C8\" opacity=\".85\"><ellipse cx=\"16\" cy=\"28\" rx=\"3.6\" ry=\"2\" transform=\"rotate(-30 16 28)\"/><ellipse cx=\"14\" cy=\"70\" rx=\"3.4\" ry=\"2\" transform=\"rotate(40 14 70)\"/><ellipse cx=\"86\" cy=\"76\" rx=\"3.6\" ry=\"2\" transform=\"rotate(-15 86 76)\"/></g>",
  "outfit": "<g transform=\"translate(66 32)\"><g fill=\"#FFC2D6\" stroke=\"#FF86B3\" stroke-width=\".8\"><circle cx=\"0\" cy=\"-5\" r=\"4\"/><circle cx=\"5\" cy=\"-1\" r=\"4\"/><circle cx=\"3\" cy=\"5\" r=\"4\"/><circle cx=\"-3\" cy=\"5\" r=\"4\"/><circle cx=\"-5\" cy=\"-1\" r=\"4\"/></g><circle r=\"2.6\" fill=\"#FFE07A\"/></g>"
 },
 "skin_rep_usagi": {
  "colors": [
   "#FFF8F0",
   "#F2DDE8"
  ],
  "background": "#E9D5FF",
  "frame": "#7A2E6E",
  "scenery": "<g fill=\"#FF9A3C\"></g><g fill=\"#FF9A3C\" opacity=\".8\"><circle cx=\"16\" cy=\"70\" r=\"3\"/><circle cx=\"84\" cy=\"72\" r=\"3\"/><circle cx=\"14\" cy=\"34\" r=\"2\"/></g>",
  "outfit": "<g stroke=\"#5A2A4A\" stroke-width=\"2\"><ellipse cx=\"36\" cy=\"14\" rx=\"7.5\" ry=\"17\" fill=\"#FBF3EC\" transform=\"rotate(-14 36 14)\"/><ellipse cx=\"66\" cy=\"14\" rx=\"7.5\" ry=\"17\" fill=\"#FBF3EC\" transform=\"rotate(16 66 14)\"/></g><ellipse cx=\"36\" cy=\"15\" rx=\"3.6\" ry=\"11\" fill=\"#E9B9E6\" transform=\"rotate(-14 36 15)\"/><ellipse cx=\"66\" cy=\"15\" rx=\"3.6\" ry=\"11\" fill=\"#E9B9E6\" transform=\"rotate(16 66 15)\"/><path d=\"M22 42 Q24 18 50 18 Q76 18 78 42Z\" fill=\"#6B2A5A\" stroke=\"#4A1D3E\" stroke-width=\"1.5\"/><path d=\"M48 42 Q72 35 92 44 Q78 50 48 46Z\" fill=\"#FF9A3C\" stroke=\"#4A1D3E\" stroke-width=\"1.5\"/><circle cx=\"50\" cy=\"18\" r=\"4\" fill=\"#A04A8A\"/><g transform=\"translate(60 29)\"><circle r=\"3.2\" fill=\"#FF9A3C\"/><g stroke=\"#FF9A3C\" stroke-width=\"1.6\" stroke-linecap=\"round\"><path d=\"M0 -8v2.5M0 5.5v2.5M-8 0h2.5M5.5 0h2.5M-5.6 -5.6l1.8 1.8M3.8 3.8l1.8 1.8M-5.6 5.6l1.8 -1.8M3.8 -3.8l1.8 -1.8\"/></g></g><ellipse cx=\"33\" cy=\"64\" rx=\"5\" ry=\"3\" fill=\"#FFB49A\" opacity=\".7\"/><ellipse cx=\"67\" cy=\"64\" rx=\"5\" ry=\"3\" fill=\"#FFB49A\" opacity=\".7\"/>"
 },
 "skin_king": {
  "colors": [
   "#FFE07A",
   "#E0A800"
  ],
  "background": "#7A1F3D",
  "frame": "#FFD24A",
  "scenery": "<g fill=\"#FFE680\"><path d=\"M0 -5l1.5 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.2 1.8.8-3.6-2.7-2.4 3.6-.4z\" transform=\"translate(16 24) scale(1)\"/><path d=\"M0 -5l1.5 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.2 1.8.8-3.6-2.7-2.4 3.6-.4z\" transform=\"translate(84 22) scale(1)\"/><path d=\"M0 -5l1.5 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.2 1.8.8-3.6-2.7-2.4 3.6-.4z\" transform=\"translate(86 76) scale(1)\"/><path d=\"M0 -5l1.5 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.2 1.8.8-3.6-2.7-2.4 3.6-.4z\" transform=\"translate(14 74) scale(1)\"/></g>",
  "outfit": "<path d=\"M28 34 L31 10 L41 22 L50 6 L59 22 L69 10 L72 34Z\" fill=\"#FFC233\" stroke=\"#B37A00\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/><rect x=\"28\" y=\"30\" width=\"44\" height=\"6\" rx=\"2\" fill=\"#E0A800\"/><circle cx=\"50\" cy=\"20\" r=\"3\" fill=\"#E5203A\"/><circle cx=\"38\" cy=\"26\" r=\"2\" fill=\"#3D8BFD\"/><circle cx=\"62\" cy=\"26\" r=\"2\" fill=\"#4CD07D\"/><path d=\"M22 78 Q50 92 78 78 L80 86 Q50 100 20 86Z\" fill=\"#B3263A\"/><g fill=\"#fff\"><circle cx=\"30\" cy=\"84\" r=\"1.5\"/><circle cx=\"42\" cy=\"88\" r=\"1.5\"/><circle cx=\"58\" cy=\"88\" r=\"1.5\"/><circle cx=\"70\" cy=\"84\" r=\"1.5\"/></g>"
 },
 "skin_phoenix": {
  "colors": [
   "#FFD166",
   "#FF3D00"
  ],
  "background": "#2A0A0A",
  "frame": "#FFCC33",
  "scenery": "<g fill=\"#FF7A00\" opacity=\".6\"><path d=\"M14 80 q-4 -10 2 -18 q2 8 6 10 q2 -6 0 -12 q8 8 4 20z\"/><path d=\"M86 80 q4 -10 -2 -18 q-2 8 -6 10 q-2 -6 0 -12 q-8 8 -4 20z\"/></g>",
  "outfit": "<path d=\"M50 28 Q44 16 48 4 Q52 12 56 8 Q56 18 62 16 Q58 24 50 28Z\" fill=\"#FFCC33\" stroke=\"#FF7A00\" stroke-width=\"1.2\"/><g fill=\"#FF7A00\" stroke=\"#FFCC33\" stroke-width=\"1.2\"><path d=\"M22 62 Q4 50 6 30 Q14 42 22 42 Q10 52 22 62Z\"/><path d=\"M78 62 Q96 50 94 30 Q86 42 78 42 Q90 52 78 62Z\"/></g>"
 }
};
