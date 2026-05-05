/**
 * Phase 2: style/scene → default mode string & chord progression (C as tonal center).
 * See docs/harmony_rules.md. Keys must match Chinese keywords in keyword_profiles.json.
 */

const CHORDS_FROM_STYLE_KEYWORD = {
  中国风: ["C", "G", "Am", "Em"],
  古风: ["C", "G", "Am", "Dm"],
  爵士: ["Dm7", "G7", "Cmaj7", "A7"],
  电子: ["C", "Am", "Dm", "G"],
  古典: ["C", "G", "Em", "Am"],
  民谣: ["C", "F", "G", "Am"],
  摇滚: ["C", "Bb", "F", "G"],
  蓝调: ["C7", "F7", "C7", "G7"],
  流行: ["C", "G", "Am", "F"],
  民族: ["C", "G", "Am", "Em"],
  日系: ["C", "G", "Bm", "Em"],
  拉丁: ["C", "F", "G", "Dm"],
  教堂: ["C", "F", "C", "G"],
  赛博朋克: ["Cm", "Ab", "Bb", "G"],
  电影感: ["C", "Am", "F", "G"],
  新世纪: ["C", "G", "Am", "G"],
  现代: ["C", "G", "Am", "F"],
};

const MODE_FROM_STYLE_KEYWORD = {
  中国风: "C pentatonic / Chinese-traditional palette",
  古风: "C pentatonic / guqin-like color",
  爵士: "C major with approachable jazz extensions (ii–V–I color)",
  电子: "C major / synth-pop tonal center",
  古典: "C major / classical diatonic phrasing",
  民谣: "C major / folk diatonic",
  摇滚: "C major / rock power-center",
  蓝调: "C blues tonality (mixolydian / blue notes)",
  流行: "C major / pop diatonic",
  民族: "C major / ethnic pentatonic color",
  日系: "C major / bright J-pop tonal center",
  拉丁: "C major / Latin syncopation on diatonic harmony",
  教堂: "C modal / sacred organ-like color",
  赛博朋克: "C minor / dark synth palette",
  电影感: "C major / cinematic hybrid harmony",
  新世纪: "C major / new-age diatonic wash",
  现代: "C major / modern light-electronic center",
};

const CHORDS_FROM_SCENE_KEYWORD = {
  草原: ["C", "G", "Am", "F"],
  太空: ["C", "Am", "Dm", "G"],
  夜晚: ["Am", "F", "C", "G"],
  城市: ["C", "G", "Am", "F"],
  海边: ["C", "F", "G", "Am"],
  山谷: ["C", "G", "Am", "Em"],
  古堡: ["Am", "Dm", "E", "Am"],
  沙漠: ["C", "Bm", "Am", "G"],
  雨天: ["Am", "G", "F", "C"],
};

const MODE_FROM_SCENE_KEYWORD = {
  草原: "C major pentatonic / open grassland",
  太空: "C major / weightless ambient center",
  夜晚: "C minor-leaning / nocturnal color",
  城市: "C major / urban night lights",
  海边: "C major / gentle coastal diatonic",
  山谷: "C major pentatonic / wide echo space",
  古堡: "C minor / gothic modal color",
  沙漠: "C major / sparse desert openness",
  雨天: "C major / intimate rainy-day warmth",
};

module.exports = {
  CHORDS_FROM_STYLE_KEYWORD,
  MODE_FROM_STYLE_KEYWORD,
  CHORDS_FROM_SCENE_KEYWORD,
  MODE_FROM_SCENE_KEYWORD,
};
