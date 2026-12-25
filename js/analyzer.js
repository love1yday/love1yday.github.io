import { QUESTION_GUIDES } from './question-guides.js';

export const MIN_NOTE_CHARS = 15;

const DATA_NUMBER_RE =
  /\d+(?:\.\d+)?\s*(?:%|‰|倍|万|亿|千|元|块|年|月|天|小时|成|折|单|人|平)/g;

const EVIDENCE_CUE_WORDS = [
  '比如',
  '例如',
  '数据',
  '案例',
  '实际',
  '算下来',
  '对比',
  '成本',
  '毛利',
  '利润',
  '统计',
  '观察',
  '财报',
  '调研',
  '比例',
  '区间',
];

const EMOTION_ABS_WORDS = [
  '黑心',
  '没良心',
  '活该',
  '全是骗子',
  '肯定涨',
  '肯定跌',
  '一定涨',
  '一定跌',
  '绝对',
  '毫无意义',
  '垃圾',
  '傻子',
  '割韭菜',
  '太坏',
  '注定失败',
  '百分百',
  '不可能',
  '永远不会',
  '全都是',
];

const NEGATION_PREFIX_RE = /(?:并非|不是|未必|少有|很难|不|非|没|未|别)$/;

const BOUNDARY_CUES = [
  '但是',
  '然而',
  '不过',
  '前提',
  '条件',
  '反例',
  '例外',
  '取决于',
  '边界',
  '另一方面',
  '反之',
  '风险',
  '代价',
  '局限',
  '未必',
  '不一定',
  '除非',
  '否则',
  '相反',
];

const ACTION_CUES = [
  '对我',
  '自己',
  '我的',
  '接下来',
  '我会',
  '打算',
  '避免',
  '选择',
  '策略',
  '岗位',
  '行业',
  '配置',
  '观察',
  '验证',
  '行动',
  '决策',
  '止损',
  '提升',
  '调整',
  '准备',
  '规划',
];

function countMeaningfulChars(text) {
  return String(text || '').replace(/\s+/g, '').length;
}

function findMatchedKeywords(lowerText, keywords) {
  const hits = [];
  for (const kw of keywords || []) {
    const token = String(kw || '').toLowerCase();
    if (token && lowerText.includes(token)) {
      hits.push(kw);
    }
  }
  return hits;
}

function findNonNegatedToneHits(text) {
  const hits = [];
  for (const term of EMOTION_ABS_WORDS) {
    let searchFrom = 0;
    let foundNonNegated = false;

    while (searchFrom < text.length) {
      const idx = text.indexOf(term, searchFrom);
      if (idx === -1) break;
      const prefix = text.slice(Math.max(0, idx - 3), idx);
      if (!NEGATION_PREFIX_RE.test(prefix)) {
        foundNonNegated = true;
        break;
      }
      searchFrom = idx + term.length;
    }

    if (foundNonNegated) {
      hits.push(term);
    }
  }
  return hits;
}

function getTier(score) {
  if (score >= 85) return { label: '深度通透', cls: 'is-done' };
  if (score >= 65) return { label: '结构扎实', cls: 'is-done' };
  if (score >= 45) return { label: '框架初成', cls: 'is-mid' };
  return { label: '待深化', cls: 'is-pending' };
}

export function analyzeQuestionNote(question, rawNoteText) {
  const qId = question?.id;
  const guide = QUESTION_GUIDES[qId] || null;
  const text = String(rawNoteText ?? '').trim();
  const charCount = countMeaningfulChars(text);

  if (charCount < MIN_NOTE_CHARS || !guide) {
    return {
      valid: false,
      charCount,
      minChars: MIN_NOTE_CHARS,
      guide,
    };
  }

  const lower = text.toLowerCase();

  // 1. Core variable coverage (50 pts)
  const coveredDimensions = [];
  const missingDimensions = [];
  for (const dim of guide.dimensions || []) {
    const matchedKeywords = findMatchedKeywords(lower, dim.keywords);
    if (matchedKeywords.length > 0) {
      coveredDimensions.push({ ...dim, matchedKeywords });
    } else {
      missingDimensions.push(dim);
    }
  }
  const totalDims = (guide.dimensions || []).length;
  const coverageScore =
    totalDims > 0 ? Math.round((coveredDimensions.length / totalDims) * 50) : 0;

  // 2. Fact / Data / Case support (15 pts)
  const dataMatches = text.match(DATA_NUMBER_RE) || [];
  const cueMatches = findMatchedKeywords(lower, EVIDENCE_CUE_WORDS);
  let factScore = 0;
  let factStatus = 'miss';
  let factDetail = '未检测到具体数字、比例或案例线索';
  if ((dataMatches.length >= 1 && cueMatches.length >= 1) || dataMatches.length >= 2) {
    factScore = 15;
    factStatus = 'pass';
    const preview = [...dataMatches.slice(0, 2), ...cueMatches.slice(0, 2)].join('、');
    factDetail = `含事实/案例支撑（如：${preview}）`;
  } else if (dataMatches.length >= 1 || cueMatches.length >= 1) {
    factScore = 8;
    factStatus = 'warn';
    const preview = [...dataMatches.slice(0, 2), ...cueMatches.slice(0, 2)].join('、');
    factDetail = `仅含部分线索（${preview}），建议再补 1 个量化数据或真实案例`;
  }

  // 3. De-emotionalized & non-absolutist tone (15 pts)
  const toneHits = findNonNegatedToneHits(text);
  const toneScore = Math.max(0, 15 - toneHits.length * 5);
  const toneStatus = toneHits.length === 0 ? 'pass' : toneHits.length === 1 ? 'warn' : 'miss';
  const toneDetail =
    toneHits.length === 0
      ? '表述克制，未检测到明显情绪化或绝对词'
      : `检测到 ${toneHits.length} 处情绪/绝对表达：${toneHits.join('、')}`;

  // 4. Boundary / Counter-argument perspective (10 pts)
  const boundaryHits = findMatchedKeywords(lower, BOUNDARY_CUES);
  const hasConditionalNeg = /如果.{1,16}不/.test(text);
  const hasBoundary = boundaryHits.length > 0 || hasConditionalNeg;
  const boundaryScore = hasBoundary ? 10 : 0;
  const boundaryStatus = hasBoundary ? 'pass' : 'miss';
  const boundaryDetail = hasBoundary
    ? `已纳入前提或反面视角（${boundaryHits.slice(0, 3).join('、') || '条件反转'}）`
    : '缺少成立前提、反例或“什么情况下结论失效”';

  // 5. Personal relevance / Action takeaway (10 pts)
  const actionHits = findMatchedKeywords(lower, ACTION_CUES);
  const hasAction = actionHits.length > 0;
  const actionScore = hasAction ? 10 : 0;
  const actionStatus = hasAction ? 'pass' : 'miss';
  const actionDetail = hasAction
    ? `已落到自身或行动（${actionHits.slice(0, 3).join('、')}）`
    : '建议补一句：这对我的岗位、钱袋或下一步选择有什么影响？';

  const score = Math.min(
    100,
    coverageScore + factScore + toneScore + boundaryScore + actionScore,
  );
  const tierInfo = getTier(score);

  const checks = [
    {
      id: 'fact',
      label: '事实 / 数据 / 案例（#12）',
      points: factScore,
      max: 15,
      status: factStatus,
      detail: factDetail,
    },
    {
      id: 'tone',
      label: '去情绪化 / 绝对词（#8 / #12）',
      points: toneScore,
      max: 15,
      status: toneStatus,
      detail: toneDetail,
      hits: toneHits,
    },
    {
      id: 'boundary',
      label: '边界条件 / 反面视角（#5）',
      points: boundaryScore,
      max: 10,
      status: boundaryStatus,
      detail: boundaryDetail,
    },
    {
      id: 'action',
      label: '切身影响 / 行动落点（#1）',
      points: actionScore,
      max: 10,
      status: actionStatus,
      detail: actionDetail,
    },
  ];

  // Top 2-3 prioritized suggestions
  const suggestions = [];
  if (missingDimensions.length > 0) {
    const names = missingDimensions.slice(0, 3).map((d) => `「${d.label}」`).join('、');
    suggestions.push(`优先补上遗漏的核心变量：${names}，它们直接决定判断的完整度。`);
  }
  if (toneHits.length > 0) {
    suggestions.push(`尝试把「${toneHits.slice(0, 3).join('、')}」改写成可核验的事实或概率描述。`);
  }
  if (factScore < 15) {
    suggestions.push('补进 1 个具体数字（占比、金额、周期）或身边真实案例，避免纯抽象感想。');
  }
  if (!hasBoundary && suggestions.length < 3) {
    suggestions.push('补一段反面论证：这个结论在什么条件或反例下会失效？');
  }
  if (!hasAction && suggestions.length < 3) {
    suggestions.push('收尾加上 1 句切身动作：想清楚之后，我接下来 60 天打算调整或验证什么？');
  }

  return {
    valid: true,
    charCount,
    score,
    coverageScore,
    tier: tierInfo.label,
    tierClass: tierInfo.cls,
    coveredDimensions,
    missingDimensions,
    checks,
    suggestions: suggestions.slice(0, 3),
    guide,
  };
}

export function buildAICritiquePrompt(question, noteText, analysis) {
  const qText = question?.question || '';
  const qCat = question?.category || '认知研究';
  const qDay = question?.day ? `Day ${question.day}` : '';
  const qAngle = question?.angle || '';
  const userNote = String(noteText || '').trim() || '（尚未填写笔记）';

  const covered =
    analysis?.valid && analysis.coveredDimensions?.length
      ? analysis.coveredDimensions.map((d) => d.label).join('、')
      : '无';
  const missing =
    analysis?.valid && analysis.missingDimensions?.length
      ? analysis.missingDimensions.map((d) => d.label).join('、')
      : analysis?.valid
        ? '已全部提及'
        : '尚未完成本地自检';

  return [
    '你是一位冷静、严谨、懂经济学与决策心理学的认知教练。请帮我审阅下面这条个人研究笔记，不要泛泛表扬，直接指出问题并帮我升级思考。',
    '',
    `【研究题目】${qDay ? `${qDay} · ` : ''}${qCat} — ${qText}`,
    qAngle ? `【参考切入点】${qAngle}` : '',
    '',
    '【我的研究笔记】',
    userNote,
    '',
    `【本地初检参考】已触及维度：${covered} ｜ 可能遗漏维度：${missing}`,
    '',
    '请严格按以下 4 部分输出点评：',
    '1. 事实 / 观点 / 情绪剥离：指出我把哪些观点或情绪当成了事实，或者用了哪些过度绝对的判断。',
    '2. 逻辑漏洞与隐藏假设：我默认了哪 1–2 个未必成立的前提？是否存在相关当因果、幸存者偏差？',
    '3. 利益与激励盲区：结合激励结构与关键变量，我最核心的漏项是什么？（用通俗例子讲清）',
    '4. 升级行动：给我 2 个锋利的反面追问，以及 1 条未来 60 天可观察、可证伪的个人判断句子。',
  ]
    .filter((line) => line !== '')
    .join('\n');
}
