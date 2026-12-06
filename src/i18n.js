// 界面文字：英文（默认）/ 中文。?lang=zh 或页面右上角的按钮 / L 键切换，选择记在 localStorage 里。
const T = {
  en: {
    title: 'Pixel Bubbles',
    hint: ['Dip in a jar, then hold to blow', '1–4 · tools', 'Right-click · pop', 'B · scene', 'M · sound', 'D · demo'],
    other: '中文',
    recipes: { classic: 'Classic', ruby: 'Ruby', emerald: 'Emerald', sapphire: 'Sapphire', amethyst: 'Amethyst', paraiba: 'Paraiba', citrine: 'Citrine', opal: 'Black Opal', moonstone: 'Moonstone', galaxy: 'Galaxy', aurora: 'Aurora', sakura: 'Sakura' },
    tools: { straw: 'Straw', ring: 'Ring', flower: 'Flower', star: 'Star wand' },
    scenes: { leaf: 'Morning Leaf', night: 'Violet Night', sea: 'Dusk Sea', dream: 'Starry Ladybug', galaxy: 'Milky Way' },
    soft: ['sharp', 'soft', 'softer'],
    empty: 'empty — dip in a jar',
    jar: 'Jar',
    sfx: 'SFX', synth: 'Synth score', custom: 'Custom track', sfxOnly: 'SFX only', muted: 'Muted', clickSound: 'click for sound',
  },
  zh: {
    title: '像素泡泡',
    hint: ['先伸进罐子蘸一下，再按住吹', '1–4 · 换工具', '右键 · 戳破', 'B · 换背景', 'M · 声音', 'D · 自动演示'],
    other: 'EN',
    recipes: { classic: '经典皂液', ruby: '红宝石', emerald: '祖母绿', sapphire: '蓝宝石', amethyst: '紫水晶', paraiba: '帕拉伊巴', citrine: '蜜糖黄钻', opal: '黑欧泊', moonstone: '月光石', galaxy: '银河', aurora: '极光', sakura: '樱花' },
    tools: { straw: '吸管', ring: '大圆环', flower: '连珠花洒', star: '星星魔杖' },
    scenes: { leaf: '晨露绿叶', night: '紫夜星空', sea: '黄昏海边', dream: '星夜瓢虫', galaxy: '银河' },
    soft: ['原画', '柔焦', '深柔焦'],
    empty: '空，先去罐子里蘸一下',
    jar: '罐子',
    sfx: '音效', synth: '合成配乐', custom: '自选音乐', sfxOnly: '只有音效', muted: '静音', clickSound: '点一下开声音',
  },
};

const q = new URLSearchParams(location.search);
let lang = q.get('lang') || (() => { try { return localStorage.getItem('pb-lang'); } catch { return null; } })() || 'en';
if (!T[lang]) lang = 'en';
export const t = () => T[lang];
export const getLang = () => lang;
export function toggleLang() {
  lang = lang === 'en' ? 'zh' : 'en';
  try { localStorage.setItem('pb-lang', lang); } catch { /* 隐私模式下存不了就算了 */ }
}
