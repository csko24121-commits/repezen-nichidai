# 追加アイテム100個の定義（絵とデータベースを同じ表から作る）
COLORS = [  # code, name, rarity, c1, c2
 ('col_vanilla','バニラ','N','#FFF6D8','#F2D98C'), ('col_mocha','モカ','N','#D9B48F','#9C6B3F'),
 ('col_lemon','レモン','N','#FFF59A','#F2CF00'), ('col_matcha','まっちゃ','N','#C9E59A','#7BA33A'),
 ('col_soda','ソーダ','N','#B8F1FF','#44C3E8'), ('col_grape','ぶどう','N','#D5B3FF','#7A3FC9'),
 ('col_tomato','トマト','N','#FF9E8A','#E8432C'), ('col_snow','ゆき','N','#FFFFFF','#CFDDEA'),
 ('col_charcoal','すみ','N','#9AA0AA','#3A3F4A'), ('col_coral','コーラル','N','#FFC1B0','#FF6F61'),
 ('col_wasabi','わさび','N','#E0F5B0','#9CC24A'), ('col_azuki','あずき','N','#D29A9A','#7A3B3B'),
 ('col_ruby','ルビー','R','#FF8AA8','#C2124F'), ('col_sapphire','サファイア','R','#8AB8FF','#1440B8'),
 ('col_emerald','エメラルド','R','#8AF0C0','#0E8A5A'), ('col_amber','こはく','R','#FFD08A','#C27512'),
 ('col_cotton','わたあめ','R','#FFD1F0','#9FD2FF'), ('col_yuyake','ゆうやけ','R','#FFC371','#FF5F6D'),
 ('col_mintchoco','チョコミント','R','#B9F5E4','#5A3A2A'), ('col_mochi','さくらもち','R','#FFE0EA','#8FCB7A'),
 ('col_pearl','しんじゅ','SR','#FFFFFF','#D9C6EE'), ('col_lava','ようがん','SR','#FFB347','#A3001A'),
 ('col_deepsea','しんかい','SR','#4FC3F7','#0B1D51'), ('col_platinum','プラチナ','SSR','#FFFFFF','#8E9AAE'),
]

def grad(stops, vertical=True):
    x2, y2 = ('0', '1') if vertical else ('1', '1')
    s = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<defs><linearGradient id="__ID__b" x1="0" y1="0" x2="{x2}" y2="{y2}">{s}</linearGradient></defs><rect width="100" height="100" rx="50" fill="url(#__ID__b)"/>'

def plain(c): return f'<rect width="100" height="100" rx="50" fill="{c}"/>'

def dots(bg, dot):
    pts = [(14, 30), (30, 14), (70, 14), (86, 30), (12, 70), (88, 70), (26, 88), (74, 88), (50, 8), (8, 50), (92, 50)]
    return plain(bg) + f'<g fill="{dot}">' + ''.join(f'<circle cx="{x}" cy="{y}" r="3.2"/>' for x, y in pts) + '</g>'

STAR = 'M0 -5l1.5 3.3 3.6.4-2.7 2.4.8 3.6L0 2.9l-3.2 1.8.8-3.6-2.7-2.4 3.6-.4z'
HEART = 'M0 3C-6-1-5-6-2.5-6 -1-6 0-5 0-4 0-5 1-6 2.5-6 5-6 6-1 0 3z'

def place(path, fill, pts, scale=1):
    return f'<g fill="{fill}">' + ''.join(f'<path d="{path}" transform="translate({x} {y}) scale({scale})"/>' for x, y in pts) + '</g>'

EDGE = [(14, 24), (82, 18), (88, 62), (12, 66), (28, 88), (74, 88), (50, 6)]

BGS = [  # code, name, rarity, svg
 ('bg_dot_pink', '水玉ピンク', 'N', dots('#FFE3EE', '#fff')),
 ('bg_dot_blue', '水玉ブルー', 'N', dots('#DDEEFF', '#fff')),
 ('bg_stripe', 'レモンストライプ', 'N', plain('#FFF6C2') + '<g stroke="#FFE680" stroke-width="7">' + ''.join(f'<path d="M{x} -10 L{x-40} 110"/>' for x in range(10, 160, 18)) + '</g>'),
 ('bg_check', 'グリーンチェック', 'N', plain('#E8F7E4') + '<g fill="#BFE6B5" opacity=".7">' + ''.join(f'<rect x="{x}" y="0" width="10" height="100"/>' for x in range(0, 100, 20)) + ''.join(f'<rect x="0" y="{y}" width="100" height="10"/>' for y in range(0, 100, 20)) + '</g>'),
 ('bg_mint', 'ミント', 'N', plain('#D8F7EC')),
 ('bg_lavender', 'ラベンダー', 'N', plain('#EDE3FF')),
 ('bg_cloudy', 'くもり空', 'N', grad([('0', '#C9D6E3'), ('1', '#EEF3F8')]) + '<g fill="#fff" opacity=".9"><ellipse cx="22" cy="24" rx="14" ry="6"/><ellipse cx="76" cy="18" rx="12" ry="5"/><ellipse cx="84" cy="80" rx="10" ry="4"/></g>'),
 ('bg_grass', 'そうげん', 'N', grad([('0', '#BFE8FF'), ('.6', '#E8F8FF'), ('.6', '#9BDB7A'), ('1', '#6BBF4A')])),
 ('bg_hearts', 'ハートいっぱい', 'R', plain('#FFE6EE') + place(HEART, '#FF7EA8', EDGE, 1.3)),
 ('bg_stars', 'きらきら星', 'R', grad([('0', '#5B6CF0'), ('1', '#A88BFF')]) + place(STAR, '#FFF3A8', EDGE, 1.1)),
 ('bg_rainbow', 'にじ', 'R', plain('#E6F6FF') + '<g fill="none" stroke-width="6">' + ''.join(f'<path d="M{8+i*6} 90 A{42-i*6} {42-i*6} 0 0 1 {92-i*6} 90" stroke="{c}"/>' for i, c in enumerate(['#FF5C8A', '#FFB238', '#FFE14D', '#4CD07D', '#3D8BFD', '#9B7BEA'])) + '</g>'),
 ('bg_snowfall', 'ゆきふる夜', 'R', plain('#2C3E66') + '<g fill="#fff">' + ''.join(f'<circle cx="{x}" cy="{y}" r="{r}"/>' for x, y, r in [(14, 30, 2), (30, 14, 1.5), (72, 12, 2), (86, 32, 1.6), (12, 64, 1.6), (88, 68, 2), (24, 86, 1.8), (76, 88, 1.5), (50, 6, 1.4)]) + '</g><path d="M6 84 Q50 74 94 84 V90 A50 50 0 0 1 6 90Z" fill="#EAF3FF"/>'),
 ('bg_mountain', 'やま', 'R', grad([('0', '#9ED8FF'), ('1', '#E6F5FF')]) + '<path d="M0 84 L28 46 L44 66 L64 38 L100 84 V100 H0Z" fill="#6E9F6A"/><path d="M58 46 L64 38 L70 46 L66 44 L62 47Z" fill="#fff"/>'),
 ('bg_beach', 'ビーチ', 'R', grad([('0', '#7FD3FF'), ('.62', '#BFEFFF'), ('.62', '#4FB6E8'), ('.74', '#4FB6E8'), ('.74', '#FFE3A3'), ('1', '#FFD27A')]) + '<circle cx="80" cy="22" r="8" fill="#FFE14D"/>'),
 ('bg_board', 'こくばん', 'R', plain('#2F5E46') + '<g stroke="#fff" stroke-width="1.6" fill="none" opacity=".75" stroke-linecap="round"><path d="M14 30h14M18 26v8"/><path d="M70 22q6-6 12 0"/><path d="M12 72l10-6 6 8"/><path d="M76 74h12M76 80h8"/></g>'),
 ('bg_citynight', 'よるの街', 'SR', grad([('0', '#1A1446'), ('1', '#4A2A7A')]) + '<g fill="#120E2E">' + ''.join(f'<rect x="{x}" y="{y}" width="{w}" height="{100-y}"/>' for x, y, w in [(4, 66, 14), (18, 56, 12), (30, 70, 10), (40, 50, 14), (54, 62, 12), (66, 44, 12), (78, 60, 12), (90, 68, 10)]) + '</g><g fill="#FFD866">' + ''.join(f'<rect x="{x}" y="{y}" width="2.4" height="2.4"/>' for x, y in [(8, 72), (22, 62), (22, 70), (44, 56), (48, 64), (58, 68), (70, 50), (70, 58), (82, 66)]) + '</g><circle cx="78" cy="18" r="6" fill="#FFF3B0"/>'),
 ('bg_fireworks', 'はなび', 'SR', plain('#161B3D') + ''.join(f'<g stroke="{c}" stroke-width="2" stroke-linecap="round">' + ''.join(f'<path d="M{x} {y} l{dx} {dy}"/>' for dx, dy in [(0, -9), (6, -6), (9, 0), (6, 6), (0, 9), (-6, 6), (-9, 0), (-6, -6)]) + '</g>' for x, y, c in [(24, 26, '#FF5C8A'), (76, 22, '#FFE14D'), (80, 74, '#4CD07D'), (18, 72, '#5DB4FF')])),
 ('bg_xmas', 'クリスマスの夜', 'SR', plain('#163A2E') + '<g fill="#fff"><circle cx="14" cy="28" r="1.6"/><circle cx="86" cy="26" r="1.8"/><circle cx="24" cy="12" r="1.3"/><circle cx="78" cy="10" r="1.3"/></g><g><path d="M14 90 L22 62 L30 90Z M70 90 L80 56 L90 90Z" fill="#2E8B57"/><path d="M80 52l1.4 3 3.2.4-2.4 2.2.7 3.2-2.9-1.6-2.9 1.6.7-3.2-2.4-2.2 3.2-.4z" fill="#FFD24A"/><circle cx="76" cy="74" r="2" fill="#E5484D"/><circle cx="84" cy="80" r="2" fill="#FFD24A"/><circle cx="22" cy="78" r="1.8" fill="#E5484D"/></g>'),
 ('bg_planet', 'うちゅう', 'SR', plain('#0E1033') + '<g fill="#fff"><circle cx="18" cy="22" r="1.4"/><circle cx="84" cy="70" r="1.2"/><circle cx="30" cy="86" r="1"/><circle cx="12" cy="56" r="1"/></g><circle cx="78" cy="24" r="11" fill="#FF9F6B"/><ellipse cx="78" cy="24" rx="18" ry="4" fill="none" stroke="#FFD9B5" stroke-width="2" transform="rotate(-18 78 24)"/>'),
 ('bg_galaxy', 'ぎんが', 'SSR', '<defs><radialGradient id="__ID__b" cx=".5" cy=".5" r=".6"><stop offset="0" stop-color="#FFD6F5"/><stop offset=".35" stop-color="#9B5BEA"/><stop offset=".7" stop-color="#2B1B6B"/><stop offset="1" stop-color="#090622"/></radialGradient></defs><rect width="100" height="100" rx="50" fill="url(#__ID__b)"/><g fill="none" stroke="#fff" stroke-width="1.4" opacity=".5"><path d="M50 50 m-30 0 a30 12 -20 1 0 60 0 a30 12 -20 1 0 -60 0"/></g>' + place(STAR, '#FFF7C2', [(14, 20), (86, 30), (80, 84), (18, 80)], 1)),
]

def ring(c, w=5): return f'<circle cx="50" cy="50" r="47" fill="none" stroke="{c}" stroke-width="{w}"/>'
AROUND = [(50, 3.5), (83, 17), (96.5, 50), (83, 83), (50, 96.5), (17, 83), (3.5, 50), (17, 17)]
FRAMES = [
 ('fr_pink', 'ピンク', 'N', ring('#FF9FBF')), ('fr_blue', 'ブルー', 'N', ring('#5DA8FF')),
 ('fr_green', 'グリーン', 'N', ring('#5FCB7E')), ('fr_purple', 'パープル', 'N', ring('#A57BFF')),
 ('fr_orange', 'オレンジ', 'N', ring('#FFA43A')), ('fr_black', 'ブラック', 'N', ring('#2B2118')),
 ('fr_dashed', 'てんせん', 'R', '<circle cx="50" cy="50" r="47" fill="none" stroke="#3D8BFD" stroke-width="5" stroke-dasharray="10 6"/>'),
 ('fr_double', 'にじゅう', 'R', ring('#E0A800', 3) + '<circle cx="50" cy="50" r="42" fill="none" stroke="#E0A800" stroke-width="1.5"/>'),
 ('fr_dots', 'ドット', 'R', '<circle cx="50" cy="50" r="47" fill="none" stroke="#FF5C8A" stroke-width="6" stroke-dasharray="0 9.2" stroke-linecap="round"/>'),
 ('fr_candy', 'キャンディ', 'R', ring('#fff', 6) + '<circle cx="50" cy="50" r="47" fill="none" stroke="#E5484D" stroke-width="6" stroke-dasharray="7 7"/>'),
 ('fr_leaf', 'はっぱ', 'R', ring('#6BBF4A', 4) + '<g fill="#3E9B3A">' + ''.join(f'<ellipse cx="{x}" cy="{y}" rx="5" ry="2.6" transform="rotate({r} {x} {y})"/>' for (x, y), r in zip(AROUND, [0, 45, 90, 135, 0, 45, 90, 135])) + '</g>'),
 ('fr_star', 'ほしかざり', 'SR', ring('#FFD24A', 4) + place(STAR, '#FFE680', AROUND, 1.1)),
 ('fr_heart', 'ハートかざり', 'SR', ring('#FF9FBF', 4) + place(HEART, '#FF4F86', AROUND, 0.9)),
 ('fr_ice', 'こおり', 'SR', '<defs><linearGradient id="__ID__f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E6FBFF"/><stop offset=".5" stop-color="#7FD8FF"/><stop offset="1" stop-color="#D6F5FF"/></linearGradient></defs><circle cx="50" cy="50" r="47" fill="none" stroke="url(#__ID__f)" stroke-width="6"/><g stroke="#fff" stroke-width="1.4" stroke-linecap="round">' + ''.join(f'<path d="M{x} {y-4}v8M{x-4} {y}h8M{x-3} {y-3}l6 6M{x+3} {y-3}l-6 6"/>' for x, y in AROUND[::2]) + '</g>'),
 ('fr_flame', 'ほのお', 'SSR', '<defs><linearGradient id="__ID__f" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#FFE14D"/><stop offset=".5" stop-color="#FF7A00"/><stop offset="1" stop-color="#E01E37"/></linearGradient></defs><circle cx="50" cy="50" r="46" fill="none" stroke="url(#__ID__f)" stroke-width="7"/><g fill="#FF7A00" opacity=".9">' + ''.join(f'<path d="M{x} {y} q-4 -6 0 -12 q4 6 0 12z" transform="rotate({r} 50 50)"/>' for x, y, r in [(50, 6, 0), (50, 6, 45), (50, 6, 90), (50, 6, 135), (50, 6, 180), (50, 6, 225), (50, 6, 270), (50, 6, 315)]) + '</g>'),
 ('fr_aurora', 'オーロラ', 'SSR', '<defs><linearGradient id="__ID__f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4CD07D"/><stop offset=".35" stop-color="#3CF0FF"/><stop offset=".7" stop-color="#3D8BFD"/><stop offset="1" stop-color="#C77DFF"/></linearGradient></defs><circle cx="50" cy="50" r="47" fill="none" stroke="url(#__ID__f)" stroke-width="9" opacity=".35"/><circle cx="50" cy="50" r="47" fill="none" stroke="url(#__ID__f)" stroke-width="5"/><circle cx="50" cy="50" r="47" fill="none" stroke="#fff" stroke-width="1" opacity=".8"/>'),
]

def beanie(c, c2, pom): return f'<path d="M21 42 Q22 14 50 14 Q78 14 79 42Z" fill="{c}"/><rect x="19" y="35" width="62" height="10" rx="5" fill="{c2}"/><circle cx="50" cy="12" r="6" fill="{pom}"/>'
def cap(c, brim, btn): return f'<path d="M22 42 Q24 16 50 16 Q76 16 78 42Z" fill="{c}"/><path d="M48 42 Q72 35 92 44 Q78 50 48 46Z" fill="{brim}"/><circle cx="50" cy="16" r="3" fill="{btn}"/>'
SUN = '<g transform="translate(60 29)"><circle r="3.2" fill="#FF9A3C"/><g stroke="#FF9A3C" stroke-width="1.6" stroke-linecap="round"><path d="M0 -8v2.5M0 5.5v2.5M-8 0h2.5M5.5 0h2.5M-5.6 -5.6l1.8 1.8M3.8 3.8l1.8 1.8M-5.6 5.6l1.8 -1.8M3.8 -3.8l1.8 -1.8"/></g></g>'
BUNNY_EARS = '<g stroke="#5A2A4A" stroke-width="2"><ellipse cx="36" cy="14" rx="7.5" ry="17" fill="#FBF3EC" transform="rotate(-14 36 14)"/><ellipse cx="66" cy="14" rx="7.5" ry="17" fill="#FBF3EC" transform="rotate(16 66 14)"/></g><ellipse cx="36" cy="15" rx="3.6" ry="11" fill="#E9B9E6" transform="rotate(-14 36 15)"/><ellipse cx="66" cy="15" rx="3.6" ry="11" fill="#E9B9E6" transform="rotate(16 66 15)"/>'
REP_CAP = '<path d="M22 42 Q24 18 50 18 Q76 18 78 42Z" fill="#6B2A5A" stroke="#4A1D3E" stroke-width="1.5"/><path d="M48 42 Q72 35 92 44 Q78 50 48 46Z" fill="#FF9A3C" stroke="#4A1D3E" stroke-width="1.5"/><circle cx="50" cy="18" r="4" fill="#A04A8A"/>' + SUN
SANTA = '<path d="M22 40 Q26 14 52 12 Q76 12 86 32 L78 36 Q66 22 54 24 Q40 26 40 40Z" fill="#D92B3A"/><rect x="18" y="35" width="64" height="9" rx="4.5" fill="#fff"/><circle cx="84" cy="33" r="6" fill="#fff"/>'
OUTFITS = [
 ('out_beanie_red', 'ニット帽（赤）', 'N', beanie('#E5484D', '#C2303A', '#fff')),
 ('out_beanie_navy', 'ニット帽（紺）', 'N', beanie('#2F3E6B', '#22305A', '#FFD24A')),
 ('out_cap_blue', 'キャップ（青）', 'N', cap('#3D8BFD', '#2563C9', '#2563C9')),
 ('out_cap_black', 'キャップ（黒）', 'N', cap('#2B2118', '#4A3A2E', '#FFB238')),
 ('out_hairband', 'ヘアバンド', 'N', '<path d="M21 44 Q50 20 79 44" stroke="#FF7EA8" stroke-width="6" fill="none" stroke-linecap="round"/><g transform="translate(66 28)"><path d="M0 0 L-8 -5 L-8 5Z M0 0 L8 -5 L8 5Z" fill="#FF5C8A"/><circle r="2.6" fill="#E63E6D"/></g>'),
 ('out_round_glasses', 'まるメガネ', 'N', '<g fill="none" stroke="#8A5A33" stroke-width="2.2"><circle cx="40" cy="56" r="9"/><circle cx="60" cy="56" r="9"/><path d="M49 56h2M31 54l-8-3M69 54l8-3"/></g>'),
 ('out_starpin', '星のヘアピン', 'N', '<path d="M66 26l2.6 5.4 6 .8-4.4 4.1 1.1 5.9L66 39.4l-5.3 2.8 1.1-5.9-4.4-4.1 6-.8z" fill="#FFD24A" stroke="#E0A800" stroke-width="1"/>'),
 ('out_leaf', 'あたまのはっぱ', 'N', '<path d="M50 27 Q42 12 54 4 Q62 16 50 27Z" fill="#5FCB7E" stroke="#2E8B57" stroke-width="1.4"/><path d="M50 27 Q52 16 54 8" stroke="#2E8B57" stroke-width="1.2" fill="none"/>'),
 ('out_bandaid', 'ばんそうこう', 'N', '<g transform="rotate(-25 66 67)"><rect x="57" y="63" width="18" height="8" rx="4" fill="#F7C9A0" stroke="#D9A479" stroke-width="1"/><rect x="63" y="63" width="6" height="8" fill="#EBB58A"/></g>'),
 ('out_mustache', 'おひげ', 'N', '<path d="M50 63 C46 59 38 59 34 63 C31 66 28 64 27 62 C28 69 36 71 42 68 C46 66 48 65 50 64 C52 65 54 66 58 68 C64 71 72 69 73 62 C72 64 69 66 66 63 C62 59 54 59 50 63Z" fill="#3A2A1E"/>'),
 ('out_beret', 'ベレー帽', 'R', '<ellipse cx="46" cy="29" rx="27" ry="10" fill="#C2124F" transform="rotate(-8 46 29)"/><circle cx="44" cy="18" r="3" fill="#8A0D38"/>'),
 ('out_strawhat', 'むぎわら帽子', 'R', '<ellipse cx="50" cy="35" rx="37" ry="9" fill="#F2D27A" stroke="#D9B25A" stroke-width="1"/><path d="M32 35 Q34 14 50 14 Q66 14 68 35Z" fill="#F7DC8C" stroke="#D9B25A" stroke-width="1"/><rect x="32.5" y="27" width="35" height="5" fill="#E5484D"/>'),
 ('out_bunny_ears', 'うさみみ', 'R', BUNNY_EARS),
 ('out_dog_ears', 'いぬみみ', 'R', '<g fill="#8A5A33"><path d="M26 34 Q10 38 14 64 Q24 62 32 42Z"/><path d="M74 34 Q90 38 86 64 Q76 62 68 42Z"/></g>'),
 ('out_bear_ears', 'くまみみ', 'R', '<g fill="#8A5A33"><circle cx="29" cy="31" r="9"/><circle cx="71" cy="31" r="9"/></g><g fill="#D9A479"><circle cx="29" cy="31" r="4.5"/><circle cx="71" cy="31" r="4.5"/></g>'),
 ('out_heart_glasses', 'ハートメガネ', 'R', '<g fill="#FF4F86" opacity=".85" stroke="#C2124F" stroke-width="1.2"><path d="M40 63C30 57 31 48 36 48 38 48 40 50 40 52 40 50 42 48 44 48 49 48 50 57 40 63Z"/><path d="M60 63C50 57 51 48 56 48 58 48 60 50 60 52 60 50 62 48 64 48 69 48 70 57 60 63Z"/></g><path d="M48 54h4" stroke="#C2124F" stroke-width="1.6"/>'),
 ('out_star_glasses', '星メガネ', 'R', place('M0 -9l2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L0 14.2l-5.6 3.1 1.2-6.3-4.6-4.4 6.3-.8z', '#FFD24A', [(40, 54), (60, 54)], 1) + '<path d="M47 55h6" stroke="#E0A800" stroke-width="1.6"/>'),
 ('out_earmuffs', 'イヤーマフ', 'R', '<path d="M24 56 Q24 22 50 22 Q76 22 76 56" fill="none" stroke="#9AA6B8" stroke-width="3.5"/><g fill="#FFC2D6" stroke="#FF9FBF" stroke-width="1.5"><circle cx="22" cy="58" r="8"/><circle cx="78" cy="58" r="8"/></g>'),
 ('out_bowtie', 'ちょうネクタイ', 'R', '<g transform="translate(50 84)"><path d="M0 0 L-12 -6 L-12 6Z M0 0 L12 -6 L12 6Z" fill="#E5484D"/><circle r="3" fill="#B3263A"/></g>'),
 ('out_scarf', 'マフラー', 'R', '<path d="M24 74 Q50 88 76 74 L78 82 Q50 96 22 82Z" fill="#E5484D"/><path d="M62 84 L60 98 L69 98 L71 82Z" fill="#C2303A"/><path d="M30 80 Q50 90 70 80" stroke="#fff" stroke-width="1.5" fill="none" opacity=".6"/>'),
 ('out_santa', 'サンタ帽', 'SR', SANTA),
 ('out_tophat', 'シルクハット', 'SR', '<rect x="34" y="6" width="32" height="26" rx="2" fill="#2B2118"/><rect x="26" y="30" width="48" height="6" rx="3" fill="#2B2118"/><rect x="34" y="24" width="32" height="5" fill="#C2124F"/>'),
 ('out_chef', 'コック帽', 'SR', '<g fill="#fff" stroke="#D8D0C4" stroke-width="1.5"><circle cx="38" cy="18" r="10"/><circle cx="62" cy="18" r="10"/><circle cx="50" cy="12" r="11"/><rect x="32" y="20" width="36" height="16" rx="3"/></g>'),
 ('out_fox_ears', 'きつねみみ', 'SR', '<g fill="#FF8A3D"><path d="M26 42 L28 12 L46 30Z"/><path d="M74 42 L72 12 L54 30Z"/></g><g fill="#FFF3E0"><path d="M30 34 L31 20 L40 29Z"/><path d="M70 34 L69 20 L60 29Z"/></g>'),
 ('out_monocle', 'モノクル', 'SR', '<circle cx="60" cy="56" r="9" fill="#fff" fill-opacity=".15" stroke="#E0A800" stroke-width="2.4"/><path d="M68 60 Q74 72 70 84" stroke="#E0A800" stroke-width="1.2" fill="none"/>'),
 ('out_tiara', 'ティアラ', 'SR', '<path d="M33 33 L37 22 L44 28 L50 17 L56 28 L63 22 L67 33Z" fill="#DCE6F5" stroke="#8E9AAE" stroke-width="1.4" stroke-linejoin="round"/><circle cx="50" cy="25" r="2.8" fill="#7FB2FF"/><circle cx="40" cy="29" r="1.6" fill="#FF9FBF"/><circle cx="60" cy="29" r="1.6" fill="#FF9FBF"/>'),
 ('out_rep_cap', 'レペゼンキャップ', 'SSR', REP_CAP),
 ('out_wings', '天使のはね', 'SSR', '<g fill="#fff" stroke="#BFD0E8" stroke-width="1.5"><path d="M22 60 Q2 46 6 26 Q14 38 22 38 Q8 48 22 60Z"/><path d="M78 60 Q98 46 94 26 Q86 38 78 38 Q92 48 78 60Z"/></g><ellipse cx="50" cy="18" rx="15" ry="4.5" fill="none" stroke="#FFD24A" stroke-width="3"/>'),
]

FLAKES = '<g fill="#fff" opacity=".9"><circle cx="14" cy="26" r="1.8"/><circle cx="84" cy="22" r="2"/><circle cx="88" cy="64" r="1.6"/><circle cx="12" cy="68" r="1.6"/><circle cx="28" cy="88" r="1.4"/><circle cx="72" cy="90" r="1.8"/></g>'
SKINS = [  # code, name, rarity, dict
 ('skin_snowman', 'ゆきだるま', 'R', dict(colors=['#FFFFFF', '#CFE0EE'], background='#BFE3FF', frame='#7FB2D9', scenery=FLAKES,
   outfit='<rect x="38" y="12" width="24" height="16" rx="2" fill="#2B2118"/><rect x="32" y="26" width="36" height="5" rx="2.5" fill="#2B2118"/><path d="M50 60 L64 63 L50 65Z" fill="#FF8A3D"/><path d="M26 76 Q50 88 74 76 L76 82 Q50 94 24 82Z" fill="#E5484D"/>')),
 ('skin_strawberry', 'いちご', 'R', dict(colors=['#FF8A99', '#D61F3A'], background='#FFF0F3', frame='#4CAF50', scenery='<g fill="#FFB0BE"><circle cx="16" cy="28" r="3"/><circle cx="84" cy="74" r="3"/><circle cx="82" cy="24" r="2"/></g>',
   outfit='<g fill="#4CAF50"><path d="M50 30 L40 22 L46 30 L32 28 L44 34 Z"/><path d="M50 30 L60 22 L54 30 L68 28 L56 34 Z"/><rect x="48" y="18" width="4" height="12" rx="2"/></g><g fill="#FFF3B0">' + ''.join(f'<ellipse cx="{x}" cy="{y}" rx="1.3" ry="2"/>' for x, y in [(30, 48), (70, 48), (28, 72), (72, 72), (40, 80), (60, 80), (50, 44)]) + '</g>')),
 ('skin_melonsoda', 'メロンソーダ', 'R', dict(colors=['#B6FF9E', '#2FBF4A'], background='#E6FFF1', frame='#FF4D6D', scenery='<g fill="none" stroke="#7FE3A0" stroke-width="1.5"><circle cx="16" cy="30" r="4"/><circle cx="84" cy="66" r="5"/><circle cx="22" cy="78" r="3"/><circle cx="80" cy="24" r="3"/></g>',
   outfit='<path d="M66 8 L58 34" stroke="#FF4D6D" stroke-width="4" stroke-linecap="round"/><circle cx="44" cy="26" r="6" fill="#E5203A"/><path d="M44 20 Q46 12 52 10" stroke="#3E7B2E" stroke-width="1.6" fill="none"/><circle cx="42" cy="24" r="1.6" fill="#fff" opacity=".7"/>')),
 ('skin_pumpkin', 'かぼちゃ', 'R', dict(colors=['#FFB347', '#E06A00'], background='#3B2357', frame='#FF8A00', scenery='<circle cx="80" cy="20" r="7" fill="#FFF3B0"/><path d="M12 30 q4 -4 8 0 q4 -4 8 0 q-4 2 -8 6 q-4 -4 -8 -6z" fill="#1A1028"/>',
   outfit='<path d="M48 28 Q46 18 54 14" stroke="#3E7B2E" stroke-width="4" fill="none" stroke-linecap="round"/><g fill="none" stroke="#B34A00" stroke-width="1.4" opacity=".45"><path d="M36 30 Q28 56 36 84"/><path d="M64 30 Q72 56 64 84"/></g>')),
 ('skin_santa', 'サンタさん', 'SR', dict(colors=['#FFD9C9', '#FFB49A'], background='#C8102E', frame='#FFFFFF', scenery=FLAKES,
   outfit=SANTA + '<path d="M28 68 Q30 92 50 92 Q70 92 72 68 Q64 74 58 70 Q50 76 42 70 Q36 74 28 68Z" fill="#fff" stroke="#E5E5E5" stroke-width="1"/>')),
 ('skin_reindeer', 'トナカイ', 'SR', dict(colors=['#C98A5A', '#8A5A33'], background='#E8F5E9', frame='#C8102E', scenery='<g fill="#2E8B57"><ellipse cx="16" cy="30" rx="5" ry="2.6" transform="rotate(30 16 30)"/><ellipse cx="84" cy="72" rx="5" ry="2.6" transform="rotate(-30 84 72)"/></g><g fill="#E5484D"><circle cx="20" cy="33" r="1.8"/><circle cx="80" cy="76" r="1.8"/></g>',
   outfit='<g stroke="#6B4423" stroke-width="3.4" fill="none" stroke-linecap="round"><path d="M36 30 Q30 18 24 10M30 20 Q22 18 18 20M32 24 Q36 14 40 10"/><path d="M64 30 Q70 18 76 10M70 20 Q78 18 82 20M68 24 Q64 14 60 10"/></g><circle cx="50" cy="63" r="5" fill="#E5203A"/><circle cx="48.5" cy="61.5" r="1.4" fill="#fff" opacity=".7"/>')),
 ('skin_ninja', 'にんじゃ', 'SR', dict(colors=['#FFD9B8', '#F2B48A'], background='#2B2B3A', frame='#555B6E', scenery=place('M0 -6 L1.6 -1.6 6 0 1.6 1.6 0 6 -1.6 1.6 -6 0 -1.6 -1.6Z', '#8C93A8', [(16, 28), (84, 72), (82, 24)], 1),
   outfit='<path d="M20 60 Q22 90 50 90 Q78 90 80 60 Z" fill="#23263A"/><path d="M21 44 Q50 34 79 44 L79 50 Q50 40 21 50Z" fill="#23263A"/><path d="M78 46 L92 40 M78 48 L90 54" stroke="#23263A" stroke-width="4" stroke-linecap="round"/>')),
 ('skin_astronaut', 'うちゅうひこうし', 'SR', dict(colors=['#FFE0C2', '#F7C59F'], background='#0B1D51', frame='#DDE3EA', scenery='<g fill="#fff"><circle cx="14" cy="24" r="1.4"/><circle cx="86" cy="80" r="1.2"/><circle cx="20" cy="84" r="1"/></g><circle cx="82" cy="22" r="7" fill="#FFB86B"/>',
   outfit='<circle cx="50" cy="56" r="35" fill="#fff" fill-opacity=".12" stroke="#DDE3EA" stroke-width="4"/><path d="M30 36 Q40 26 52 26" stroke="#fff" stroke-width="3" fill="none" opacity=".6" stroke-linecap="round"/><path d="M50 21 V10" stroke="#DDE3EA" stroke-width="2.4"/><circle cx="50" cy="9" r="3" fill="#E5484D"/>')),
 ('skin_yozakura', 'よざくら', 'SR', dict(colors=['#FFD1E3', '#FF86B3'], background='#1E1B3A', frame='#FFB0C8', scenery='<circle cx="80" cy="20" r="8" fill="#FFF3B0"/><g fill="#FFB0C8" opacity=".85"><ellipse cx="16" cy="28" rx="3.6" ry="2" transform="rotate(-30 16 28)"/><ellipse cx="14" cy="70" rx="3.4" ry="2" transform="rotate(40 14 70)"/><ellipse cx="86" cy="76" rx="3.6" ry="2" transform="rotate(-15 86 76)"/></g>',
   outfit='<g transform="translate(66 32)"><g fill="#FFC2D6" stroke="#FF86B3" stroke-width=".8"><circle cx="0" cy="-5" r="4"/><circle cx="5" cy="-1" r="4"/><circle cx="3" cy="5" r="4"/><circle cx="-3" cy="5" r="4"/><circle cx="-5" cy="-1" r="4"/></g><circle r="2.6" fill="#FFE07A"/></g>')),
 ('skin_rep_usagi', 'レペゼンうさぎ', 'SSR', dict(colors=['#FFF8F0', '#F2DDE8'], background='#E9D5FF', frame='#7A2E6E', scenery=place('M0 -4 L0 4 M-4 0 L4 0', '#FF9A3C', [], 1) + '<g fill="#FF9A3C" opacity=".8"><circle cx="16" cy="70" r="3"/><circle cx="84" cy="72" r="3"/><circle cx="14" cy="34" r="2"/></g>',
   outfit=BUNNY_EARS + REP_CAP + '<ellipse cx="33" cy="64" rx="5" ry="3" fill="#FFB49A" opacity=".7"/><ellipse cx="67" cy="64" rx="5" ry="3" fill="#FFB49A" opacity=".7"/>')),
 ('skin_king', 'おうさま', 'SSR', dict(colors=['#FFE07A', '#E0A800'], background='#7A1F3D', frame='#FFD24A', scenery=place(STAR, '#FFE680', [(16, 24), (84, 22), (86, 76), (14, 74)], 1),
   outfit='<path d="M28 34 L31 10 L41 22 L50 6 L59 22 L69 10 L72 34Z" fill="#FFC233" stroke="#B37A00" stroke-width="1.6" stroke-linejoin="round"/><rect x="28" y="30" width="44" height="6" rx="2" fill="#E0A800"/><circle cx="50" cy="20" r="3" fill="#E5203A"/><circle cx="38" cy="26" r="2" fill="#3D8BFD"/><circle cx="62" cy="26" r="2" fill="#4CD07D"/><path d="M22 78 Q50 92 78 78 L80 86 Q50 100 20 86Z" fill="#B3263A"/><g fill="#fff"><circle cx="30" cy="84" r="1.5"/><circle cx="42" cy="88" r="1.5"/><circle cx="58" cy="88" r="1.5"/><circle cx="70" cy="84" r="1.5"/></g>')),
 ('skin_phoenix', 'ほうおう', 'SSR', dict(colors=['#FFD166', '#FF3D00'], background='#2A0A0A', frame='#FFCC33', scenery='<g fill="#FF7A00" opacity=".6"><path d="M14 80 q-4 -10 2 -18 q2 8 6 10 q2 -6 0 -12 q8 8 4 20z"/><path d="M86 80 q4 -10 -2 -18 q-2 8 -6 10 q-2 -6 0 -12 q-8 8 -4 20z"/></g>',
   outfit='<path d="M50 28 Q44 16 48 4 Q52 12 56 8 Q56 18 62 16 Q58 24 50 28Z" fill="#FFCC33" stroke="#FF7A00" stroke-width="1.2"/><g fill="#FF7A00" stroke="#FFCC33" stroke-width="1.2"><path d="M22 62 Q4 50 6 30 Q14 42 22 42 Q10 52 22 62Z"/><path d="M78 62 Q96 50 94 30 Q86 42 78 42 Q90 52 78 62Z"/></g>')),
]

ALL = [('avatar_color', c, n, r) for c, n, r, *_ in COLORS] + [('avatar_bg', c, n, r) for c, n, r, _ in BGS] + \
      [('avatar_frame', c, n, r) for c, n, r, _ in FRAMES] + [('avatar_outfit', c, n, r) for c, n, r, _ in OUTFITS] + \
      [('avatar_skin', c, n, r) for c, n, r, _ in SKINS]
