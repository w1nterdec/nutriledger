import type { Category, FoodState } from '../../../src/db/schema';

export interface CuratedUsda {
  zh: string;
  /** SR Legacy description 里的关键词（全部命中才算候选，可写多个） */
  terms: string[];
  /** 排除词：命中即淘汰 */
  exclude?: string[];
  /** 明确指定 fdc_id（关键词挑不准时用） */
  fdcId?: string;
  category: Category;
  state?: FoodState;
}

/**
 * 150 条中文主食谱（口语名）↔ USDA SR Legacy。
 * 命名口径：用中国人日常叫法，英文描述进 alias 便于反查。
 */
export const CURATED_USDA: CuratedUsda[] = [
  // ── 谷薯 26 ──
  { zh: '大米（生）', terms: ['rice', 'white', 'long-grain', 'regular', 'raw'], category: 'grain_potato' },
  { zh: '糙米（生）', terms: ['rice', 'brown', 'long-grain', 'raw'], exclude: ['cooked'], category: 'grain_potato' },
  { zh: '糯米（生）', terms: ['rice', 'glutinous', 'uncooked'], fdcId: '168883', category: 'grain_potato' },
  { zh: '小米（生）', terms: ['millet', 'raw'], category: 'grain_potato' },
  { zh: '玉米', terms: ['corn', 'sweet', 'yellow', 'raw'], category: 'grain_potato' },
  { zh: '玉米面', terms: ['cornmeal', 'whole-grain', 'yellow'], category: 'grain_potato' },
  { zh: '小麦粉', terms: ['wheat', 'flour', 'white', 'all-purpose'], category: 'grain_potato' },
  { zh: '面条（生）', terms: ['noodles', 'egg', 'dry', 'enriched'], category: 'grain_potato' },
  
  { zh: '面包', terms: ['bread', 'white', 'commercially', 'prepared'], fdcId: '174924', category: 'grain_potato', state: 'cooked' },
  { zh: '燕麦片（生）', terms: ['cereals', 'oats', 'regular', 'quick'], category: 'grain_potato' },
  { zh: '荞麦（生）', terms: ['buckwheat'], exclude: ['flour'], category: 'grain_potato' },
  { zh: '高粱米', terms: ['sorghum', 'grain'], category: 'grain_potato' },
  { zh: '大麦（生）', terms: ['barley', 'pearled', 'raw'], category: 'grain_potato' },
  { zh: '红薯', terms: ['sweet potato', 'raw'], category: 'grain_potato', state: 'raw' },
  { zh: '马铃薯', terms: ['potatoes', 'flesh and skin', 'raw'], category: 'grain_potato' },
  { zh: '山药', terms: ['yam', 'raw'], category: 'grain_potato' },
  { zh: '芋头', terms: ['taro', 'raw'], category: 'grain_potato' },
  { zh: '米粉（干）', terms: ['rice noodles', 'dry'], category: 'grain_potato' },
  { zh: '粉丝（干）', terms: ['noodles', 'chinese', 'cellophane'], category: 'grain_potato' },
  { zh: '意大利面（干）', terms: ['pasta', 'dry', 'enriched'], category: 'grain_potato' },
  { zh: '饼干', terms: ['crackers', 'saltines'], category: 'grain_potato', state: 'cooked' },
  
  
  { zh: '米饭（熟）', terms: ['rice', 'white', 'long-grain', 'cooked'], exclude: ['restaurant'], category: 'grain_potato', state: 'cooked' },
  { zh: '土豆泥', terms: ['potatoes', 'mashed', 'dehydrated'], category: 'grain_potato', state: 'cooked' },

  // ── 蔬菜 30 ──
  { zh: '大白菜', terms: ['cabbage', 'chinese', 'pe-tsai'], category: 'vegetable' },
  
  { zh: '菠菜', terms: ['spinach', 'raw'], category: 'vegetable' },
  { zh: '生菜', terms: ['lettuce', 'cos or romaine', 'raw'], category: 'vegetable' },
  { zh: '芹菜', terms: ['celery', 'raw'], category: 'vegetable' },
  { zh: '黄瓜', terms: ['cucumber', 'with peel', 'raw'], category: 'vegetable' },
  { zh: '番茄', terms: ['tomatoes', 'red', 'ripe', 'raw'], category: 'vegetable' },
  { zh: '茄子', terms: ['eggplant', 'raw'], category: 'vegetable' },
  { zh: '青椒', terms: ['peppers', 'sweet', 'green', 'raw'], category: 'vegetable' },
  { zh: '胡萝卜', terms: ['carrots', 'raw'], category: 'vegetable' },
  { zh: '白萝卜', terms: ['radishes', 'oriental', 'raw'], category: 'vegetable' },
  { zh: '洋葱', terms: ['onions', 'raw'], category: 'vegetable' },
  { zh: '大蒜', terms: ['garlic', 'raw'], category: 'vegetable' },
  { zh: '生姜', terms: ['ginger root', 'raw'], category: 'vegetable' },
  { zh: '双孢菇', terms: ['mushrooms', 'white', 'raw'], category: 'vegetable' },
  { zh: '香菇', terms: ['mushrooms', 'shiitake', 'raw'], category: 'vegetable' },
  { zh: '南瓜', terms: ['pumpkin', 'raw'], category: 'vegetable' },
  { zh: '西兰花', terms: ['broccoli', 'raw'], category: 'vegetable' },
  { zh: '菜花', terms: ['cauliflower', 'raw'], category: 'vegetable' },
  { zh: '四季豆', terms: ['beans', 'snap', 'green', 'raw'], category: 'vegetable' },
  { zh: '豌豆', terms: ['peas', 'green', 'raw'], category: 'vegetable' },
  { zh: '莲藕', terms: ['lotus root', 'raw'], category: 'vegetable' },
  { zh: '竹笋', terms: ['bamboo shoots', 'raw'], category: 'vegetable' },
  { zh: '圆白菜', terms: ['cabbage', 'raw'], category: 'vegetable' },
  { zh: '芦笋', terms: ['asparagus', 'raw'], category: 'vegetable' },
  { zh: '空心菜', terms: ['water convolvulus'], category: 'vegetable' },
  { zh: '苋菜', terms: ['amaranth leaves', 'raw'], category: 'vegetable' },
  { zh: '秋葵', terms: ['okra', 'raw'], category: 'vegetable' },
  { zh: '冬瓜', terms: ['waxgourd'], category: 'vegetable' },
  { zh: '甜椒', terms: ['peppers', 'sweet', 'red', 'raw'], category: 'vegetable' },

  // ── 水果 20 ──
  { zh: '苹果', terms: ['apples', 'raw', 'with skin'], category: 'fruit' },
  { zh: '香蕉', terms: ['bananas', 'raw'], category: 'fruit' },
  { zh: '橙子', terms: ['oranges', 'raw', 'all commercial'], category: 'fruit' },
  { zh: '橘子', terms: ['tangerines', 'raw'], category: 'fruit' },
  { zh: '葡萄', terms: ['grapes', 'red or green', 'raw'], category: 'fruit' },
  { zh: '西瓜', terms: ['watermelon', 'raw'], category: 'fruit' },
  { zh: '梨', terms: ['pears', 'raw'], fdcId: '167776', category: 'fruit' },
  { zh: '桃', terms: ['peaches', 'raw'], category: 'fruit' },
  { zh: '草莓', terms: ['strawberries', 'raw'], category: 'fruit' },
  { zh: '蓝莓', terms: ['blueberries', 'raw'], category: 'fruit' },
  { zh: '芒果', terms: ['mangos', 'raw'], category: 'fruit' },
  { zh: '菠萝', terms: ['pineapple', 'raw'], category: 'fruit' },
  { zh: '猕猴桃', terms: ['kiwifruit', 'green', 'raw'], category: 'fruit' },
  { zh: '樱桃', terms: ['cherries', 'sweet', 'raw'], category: 'fruit' },
  { zh: '柠檬', terms: ['lemons', 'raw', 'without peel'], category: 'fruit' },
  
  { zh: '葡萄干', terms: ['raisins', 'seedless'], category: 'fruit' },
  { zh: '柿子', terms: ['persimmons', 'raw'], category: 'fruit' },
  { zh: '石榴', terms: ['pomegranates', 'raw'], category: 'fruit' },
  { zh: '牛油果', terms: ['avocados', 'raw'], category: 'fruit' },

  // ── 肉禽 18 ──
  { zh: '猪里脊', terms: ['pork', 'fresh', 'loin', 'tenderloin', 'raw'], category: 'meat_poultry' },
  { zh: '猪瘦肉', terms: ['pork', 'fresh', 'loin', 'separable lean', 'raw'], category: 'meat_poultry' },
  { zh: '五花肉', terms: ['pork', 'fresh', 'belly', 'raw'], category: 'meat_poultry' },
  { zh: '猪肝', terms: ['pork', 'fresh', 'liver', 'raw'], category: 'meat_poultry' },
  { zh: '猪蹄', terms: ['pork', 'fresh', 'feet', 'raw'], category: 'meat_poultry' },
  { zh: '牛肉（瘦）', terms: ['beef', 'round', 'separable lean', 'raw'], category: 'meat_poultry' },
  { zh: '牛腩', terms: ['beef', 'chuck', 'separable lean', 'raw'], category: 'meat_poultry' },
  { zh: '牛肝', terms: ['beef', 'liver', 'raw'], category: 'meat_poultry' },
  { zh: '羊肉', terms: ['lamb', 'leg', 'separable lean', 'raw'], category: 'meat_poultry' },
  { zh: '鸡胸肉', terms: ['chicken', 'breast', 'meat only', 'raw'], category: 'meat_poultry' },
  { zh: '鸡腿', terms: ['chicken', 'thigh', 'meat only', 'raw'], category: 'meat_poultry' },
  { zh: '鸡翅', terms: ['chicken', 'wing', 'raw'], category: 'meat_poultry' },
  { zh: '鸭肉', terms: ['duck', 'meat only', 'raw'], category: 'meat_poultry' },
  { zh: '火鸡肉', terms: ['turkey', 'breast', 'raw'], category: 'meat_poultry' },
  { zh: '培根', terms: ['bacon'], fdcId: '167712', category: 'meat_poultry', state: 'cooked' },
  { zh: '火腿', terms: ['ham', 'whole'], fdcId: '167876', category: 'meat_poultry', state: 'cooked' },
  
  { zh: '午餐肉', terms: ['luncheon meat', 'pork'], category: 'meat_poultry', state: 'cooked' },

  // ── 水产 14 ──
  { zh: '鲤鱼', terms: ['fish', 'carp', 'raw'], fdcId: '171952', category: 'aquatic' },
  { zh: '三文鱼', terms: ['salmon', 'raw'], exclude: ['smoked'], category: 'aquatic' },
  { zh: '金枪鱼', terms: ['tuna', 'fresh', 'raw'], category: 'aquatic' },
  { zh: '鳕鱼', terms: ['cod', 'atlantic', 'raw'], category: 'aquatic' },
  
  { zh: '虾', terms: ['shrimp', 'raw'], category: 'aquatic' },
  { zh: '蟹', terms: ['crab', 'raw'], category: 'aquatic' },
  
  { zh: '扇贝', terms: ['scallop'], fdcId: '167742', category: 'aquatic', state: 'cooked' },
  { zh: '鱿鱼', terms: ['squid', 'raw'], category: 'aquatic' },
  { zh: '海带', terms: ['kelp', 'raw'], category: 'aquatic' },
  { zh: '紫菜', terms: ['seaweed', 'laver'], category: 'aquatic' },
  { zh: '牡蛎', terms: ['oyster'], fdcId: '171978', category: 'aquatic' },

  // ── 蛋奶豆坚果 25 ──
  { zh: '鸡蛋', terms: ['egg', 'whole', 'raw', 'fresh'], exclude: ['white', 'yolk'], category: 'egg' },
  { zh: '鸭蛋', terms: ['egg', 'duck'], fdcId: '172189', category: 'egg' },
  { zh: '牛奶', terms: ['milk', 'whole', '3.25%'], category: 'dairy' },
  { zh: '脱脂牛奶', terms: ['milk', 'nonfat'], category: 'dairy' },
  { zh: '酸奶', terms: ['yogurt', 'plain', 'whole milk'], category: 'dairy' },
  { zh: '奶酪', terms: ['cheese', 'cheddar'], category: 'dairy' },
  { zh: '黄油', terms: ['butter', 'salted'], category: 'fat_oil' },
  { zh: '豆腐', terms: ['tofu', 'firm', 'prepared with calcium sulfate'], category: 'soy_nut' },
  { zh: '豆浆', terms: ['soymilk'], fdcId: '172446', category: 'soy_nut', state: 'cooked' },
  { zh: '黄豆', terms: ['soybeans', 'mature seeds', 'raw'], category: 'soy_nut' },
  { zh: '绿豆', terms: ['mung beans', 'mature seeds', 'raw'], category: 'soy_nut' },
  { zh: '红豆', terms: ['beans', 'adzuki', 'raw'], category: 'soy_nut' },
  { zh: '花生', terms: ['peanuts', 'all types', 'raw'], category: 'soy_nut' },
  { zh: '核桃', terms: ['nuts', 'walnuts', 'english'], category: 'soy_nut' },
  { zh: '杏仁', terms: ['nuts', 'almonds'], category: 'soy_nut' },
  { zh: '腰果', terms: ['nuts', 'cashew nuts', 'raw'], category: 'soy_nut' },
  { zh: '芝麻', terms: ['seeds', 'sesame', 'whole', 'dried'], category: 'soy_nut' },
  { zh: '葵花籽', terms: ['seeds', 'sunflower seed kernels', 'dried'], category: 'soy_nut' },
  { zh: '南瓜籽', terms: ['seeds', 'pumpkin', 'kernels', 'dried'], category: 'soy_nut' },
  { zh: '鹰嘴豆', terms: ['chickpeas', 'raw'], category: 'soy_nut' },
  { zh: '黑豆', terms: ['beans', 'black', 'mature seeds', 'raw'], category: 'soy_nut' },
  { zh: '莲子', terms: ['lotus seeds', 'raw'], category: 'soy_nut' },
  { zh: '腐竹', terms: ['soybean', 'curd'], category: 'soy_nut' },
  { zh: '开心果', terms: ['nuts', 'pistachio nuts', 'raw'], category: 'soy_nut' },
  { zh: '榛子', terms: ['nuts', 'hazelnuts'], category: 'soy_nut' },

  // ── 油脂 4 ──
  { zh: '大豆油', terms: ['oil', 'soybean', 'salad or cooking'], category: 'fat_oil' },
  { zh: '花生油', terms: ['oil', 'peanut', 'salad or cooking'], category: 'fat_oil' },
  { zh: '橄榄油', terms: ['oil', 'olive', 'salad or cooking'], category: 'fat_oil' },
  ,

  // ── 饮料甜品 8 ──
  { zh: '可乐', terms: ['carbonated beverage', 'cola'], category: 'drink_dessert' },
  { zh: '橙汁', terms: ['orange juice', 'raw'], category: 'drink_dessert' },
  { zh: '咖啡（黑）', terms: ['coffee', 'brewed'], category: 'drink_dessert' },
  { zh: '茶（泡）', terms: ['tea', 'brewed'], category: 'drink_dessert' },
  { zh: '啤酒', terms: ['beer', 'regular'], category: 'drink_dessert' },
  { zh: '白砂糖', terms: ['sugars', 'granulated'], category: 'drink_dessert' },
  { zh: '蜂蜜', terms: ['honey'], category: 'drink_dessert' },
  { zh: '黑巧克力', terms: ['chocolate', 'dark', '70-85%'], category: 'drink_dessert' },
].filter(Boolean) as CuratedUsda[];
