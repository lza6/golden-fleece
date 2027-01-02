import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(fileURLToPath(new URL('../../', import.meta.url)));
export const DATA_DIR = path.join(ROOT, 'data');
export const LOG_DIR = path.join(ROOT, 'logs');
export const PROFILE_DIR = path.join(ROOT, 'chrome-profile');

export const DEFAULT_CONFIG = {
  port: 43110,
  autoStart: true,
  scrollsPerRound: 22,
  searchKeywordsPerRound: 2,
  roundGapSec: 30,
  keywords: ['羊毛', '免费 API', '免费额度', '白嫖', 'DeepSeek 免费', '免费 VPS', '学生 免费'],
  interests: ['api', 'token', 'deepseek', 'claude', 'openai', 'gpt', 'gemini', '大模型', 'llm', '算力', 'vps', '云', 'server', 'gpu'],
  dealKeywords: [
    '羊毛', '白嫖', '免费额度', '免费领', '限免', '领取', '赠送', '试用',
    '兑换码', '优惠码', '补贴', '抵扣', '代金券', '抽奖',
    '免费试用', '免费版', '免费使用', '截止', '最后一天', '限时',
    'giveaway', 'free tier', 'credits', 'coupon', 'voucher', 'trial', 'promo',
  ],
  // single words that alone are not a deal (a robot arm tweet says 大学生,
  // a paid pricing page says "output is free"); they only add 1 point each
  weakDealKeywords: ['免费', 'free', '额度', '优惠', '福利', '学生', '教育'],
  // without a strong deal word, weak words + interests must add up to this
  weakDealMinScore: 5,
  dealThreshold: 3,
  like: { enabled: true, minIntervalSec: 60, maxIntervalSec: 150, maxPerDay: 150, quietHours: [0, 7], rateLimitBackoffMs: 2 * 60 * 60 * 1000 },
  maxChannels: 20000,
  retentionDays: 2,
  pageMaxAgeMs: 6 * 60 * 60 * 1000,
  logKeepDays: 7,
  cdpPorts: [9222, 9223, 9333, 9444],
};

export function loadConfig(dataDir = DATA_DIR) {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
  } catch {
    /* first run */
  }
  const cfg = { ...DEFAULT_CONFIG, ...saved };
  cfg.like = { ...DEFAULT_CONFIG.like, ...(saved.like || {}) };
  if (!Array.isArray(cfg.keywords)) cfg.keywords = DEFAULT_CONFIG.keywords;
  if (!Array.isArray(cfg.interests)) cfg.interests = DEFAULT_CONFIG.interests;
  if (!Array.isArray(cfg.dealKeywords)) cfg.dealKeywords = DEFAULT_CONFIG.dealKeywords;
  if (!Array.isArray(cfg.weakDealKeywords)) cfg.weakDealKeywords = DEFAULT_CONFIG.weakDealKeywords;
  return cfg;
}

export function saveConfig(cfg, dataDir = DATA_DIR) {
  fs.mkdirSync(dataDir, { recursive: true });
  const editable = { keywords: cfg.keywords, interests: cfg.interests, like: cfg.like };
  const file = path.join(dataDir, 'config.json');
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(editable, null, 2), { flush: true });
  fs.renameSync(`${file}.tmp`, file);
}
