import { useState } from 'preact/hooks';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { addEntries, searchFoods } from '../db/repo';
import { getDb, state } from '../state/app';
import { createKeyStore } from '../ai/keyStore';
import { consentValid, loadAiSettings } from '../ai/config';
import { FAILURE_TEXT, identifyMeal } from '../ai/openaiCompat';
import { reencodeImage, ImageDecodeError } from '../ai/exif';
import { confidenceOf, matchItems, type MatchedItem } from '../ai/match';
import { mealTypeForHour } from '../db/repo';
import { navigate } from '../router';
import { roundKcal } from '../domain/round';

type Phase = 'idle' | 'working' | 'confirm' | 'error';

interface Row extends MatchedItem {
  picking: boolean;
  pickQuery: string;
  picks: Awaited<ReturnType<typeof searchFoods>>;
}

const emptyRow = (item: MatchedItem['item']): Row => ({
  item,
  food: null,
  score: 0,
  picking: false,
  pickQuery: '',
  picks: [],
});

export function Photo() {
  const [phase, setPhase] = useState<Phase>('idle');
  const [note, setNote] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [dropped, setDropped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [captureId, setCaptureId] = useState(0);

  const manual = (text: string): void => {
    setPhase('error');
    setNote(text);
    setPreview(null);
  };

  const capture = async (): Promise<void> => {
    setPhase('working');
    setNote(null);
    setCaptureId(Date.now());
    try {
      const settings = await loadAiSettings(getDb());
      if (!consentValid(settings)) {
        manual('还没同意发送照片：先去 AI 设置里填端点、模型并同意。');
        return;
      }
      const key = await createKeyStore().read();
      if (!key) {
        manual('还没填 API Key：去 AI 设置里填。没有 Key 也能手动记餐。');
        return;
      }

      const photo = await Camera.getPhoto({
        resultType: CameraResultType.DataUrl,
        source: CameraSource.Prompt,
        quality: 90,
        width: 2048,
        height: 2048,
        correctOrientation: true,
        saveToGallery: false,
        allowEditing: false,
      });
      if (!photo.dataUrl) throw new Error('没拿到照片');

      const original = await (await fetch(photo.dataUrl)).blob();
      const re = await reencodeImage(original);
      setPreview(re.dataUrl);

      const result = await identifyMeal(
        { fetchImpl: (input, init) => fetch(input, init) },
        {
          endpoint: settings.endpoint,
          model: settings.model,
          apiKey: key,
          // 用已同意的主机做钉扎，不是从端点现算
          ...(settings.consentedHost ? { boundHost: settings.consentedHost } : {}),
          timeoutMs: 12_000,
        },
        re.dataUrl,
      );

      if (!result.ok) {
        manual(FAILURE_TEXT[result.failure ?? 'http']);
        return;
      }

      const matched = await matchItems(getDb(), result.items);
      setRows(matched.map((row) => ({ ...emptyRow(row.item), ...row })));
      setDropped(result.dropped);
      setPhase('confirm');
      setNote(
        matched.some((row) => !row.food)
          ? '有菜名没在本地库找到，可以点「改选」搜别的，或先删掉；营养数字不猜。'
          : null,
      );
    } catch (error) {
      if (error instanceof ImageDecodeError) manual(error.message);
      else if ((error as Error).message?.includes('cancel')) {
        setPhase('idle');
        setPreview(null);
      } else manual(`识别失败：${(error as Error).message}`);
    }
  };

  const repick = async (index: number, query: string): Promise<void> => {
    const picks = query ? await searchFoods(getDb(), query, 5) : [];
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, pickQuery: query, picks } : row)));
  };

  const choose = (index: number, foodId: string): void => {
    setRows((prev) =>
      prev.map((row, i) => {
        if (i !== index) return row;
        const food = row.picks.find((f) => f.id === foodId) ?? null;
        return { ...row, food, score: food ? 1 : row.score, picking: false, pickQuery: '', picks: [] };
      }),
    );
  };

  const commit = async (): Promise<void> => {
    const usable = rows.filter((row) => row.food);
    if (usable.length === 0) {
      setNote('没有可入账的条目：先在本地库建这些食物，或改用手动记餐。');
      return;
    }
    setBusy(true);
    try {
      const mealType = mealTypeForHour(new Date().getHours());
      await addEntries(
        getDb(),
        usable.map((row, index) => ({
          food: row.food!,
          grams: row.item.grams,
          key: `photo-${captureId}-${index}`,
          origin: 'estimated',
          confidence: confidenceOf(row),
        })),
        state.get().today,
        mealType,
      );
      state.update((cur) => ({ ...cur, message: `拍照记入 ${usable.length} 项（估算）` }));
      setRows([]);
      setPreview(null);
      setPhase('idle');
      navigate('today');
    } catch (error) {
      setNote(`入账失败：${(error as Error).message}。改小克数或删掉该项再试。`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">拍照识别 · 估算</div>
          <h1 class="title">拍一餐</h1>
        </div>
        <button class="cap" type="button" onClick={() => navigate('log')}>
          手动记
        </button>
      </div>
      <div class="rule" />

      {phase === 'idle' || phase === 'working' ? (
        <>
          <p class="note">
            照片会先在手机上重新编码（剥离 EXIF、长边 ≤1568），只把这一张发往你配置的 AI 服务；识别结果要你确认才入账。
          </p>
          <div style="margin-top:var(--sp-4)">
            <button class="btn" type="button" disabled={phase === 'working'} onClick={() => void capture()}>
              {phase === 'working' ? '识别中…' : '拍照 / 选图'}
            </button>
          </div>
          <div style="margin-top:var(--sp-2)">
            <button class="btn ghost" type="button" onClick={() => navigate('aisetup')}>
              AI 设置
            </button>
          </div>
        </>
      ) : null}

      {preview ? (
        <div class="card" style="margin-top:var(--sp-4);padding:var(--sp-2)">
          <img src={preview} alt="待识别照片" style="width:100%;border-radius:var(--r-3);display:block" />
          <p class="cap" style="margin:var(--sp-1) 0 0">
            这是唯一上传的图：已重编码，无定位与元数据
          </p>
        </div>
      ) : null}

      {phase === 'confirm' ? (
        <>
          <div class="sec">
            <h2>确认</h2>
            <span>{rows.length} 项 · 改完才入账</span>
          </div>
          <div>
            {rows.map((row, index) => (
              <div class="combo" key={`${row.item.name}-${index}`} style="align-items:flex-start">
                <div class="body">
                  <div class="n">
                    {row.item.name}
                    <span class="tag est">估算</span>
                  </div>
                  <div class="d">
                    {row.food ? (
                      <>
                        → {row.food.name}
                        {row.food.kcal_100 === null
                          ? ' · 每 100 g 热量未知'
                          : ` · 每 100 g ${Math.round(row.food.kcal_100)} kcal`}
                        {' · 置信'}
                        {confidenceOf(row) === 'high' ? '高' : confidenceOf(row) === 'low' ? '低' : '中'}
                      </>
                    ) : (
                      '本地库没有这条，点「改选」搜一个，或删掉'
                    )}
                  </div>
                  <div class="d">
                    <input
                      class="search-input"
                      style="display:inline-flex;width:92px;min-height:36px;margin:0"
                      inputMode="decimal"
                      value={String(row.item.grams)}
                      aria-label={`${row.item.name} 克数`}
                      onInput={(e) => {
                        const grams = Number.parseFloat((e.currentTarget as HTMLInputElement).value);
                        if (!Number.isFinite(grams) || grams <= 0) return;
                        setRows((prev) =>
                          prev.map((r, i) => (i === index ? { ...r, item: { ...r.item, grams } } : r)),
                        );
                      }}
                    />
                    <span class="cap"> g</span>
                    {row.food?.kcal_100 != null ? (
                      <span class="cap"> · 约 {roundKcal((row.food.kcal_100 * row.item.grams) / 100)} kcal</span>
                    ) : null}
                  </div>
                  {row.picking ? (
                    <div class="d" style="display:grid;gap:var(--sp-1)">
                      <input
                        class="search-input"
                        placeholder="搜本地食物替换"
                        value={row.pickQuery}
                        onInput={(e) => void repick(index, (e.currentTarget as HTMLInputElement).value)}
                      />
                      {row.picks.map((food) => (
                        <button class="cap" type="button" key={food.id} onClick={() => choose(index, food.id)}>
                          {food.name}
                          {food.kcal_100 != null ? ` · ${Math.round(food.kcal_100)} kcal/100g` : ' · 热量未知'}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div style="display:flex;gap:var(--sp-2);flex:none">
                  <button
                    class="cap"
                    type="button"
                    onClick={() =>
                      setRows((prev) =>
                        prev.map((r, i) => (i === index ? { ...r, picking: !r.picking, picks: [] } : r)),
                      )
                    }
                  >
                    改选
                  </button>
                  <button
                    class="cap"
                    type="button"
                    onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}
                  >
                    删
                  </button>
                </div>
              </div>
            ))}
          </div>

          {dropped.length > 0 ? (
            <p class="cap" style="margin-top:var(--sp-2)">
              已忽略模型给的营养字段：{dropped.join('、')}（营养只按本地库算）
            </p>
          ) : null}

          <div style="display:grid;gap:var(--sp-2);margin-top:var(--sp-4)">
            <button class="btn" type="button" disabled={busy} onClick={() => void commit()}>
              确认入账 {rows.filter((r) => r.food).length} 项
            </button>
            <button class="btn ghost" type="button" onClick={() => navigate('log')}>
              转手动记餐
            </button>
          </div>
        </>
      ) : null}

      {phase === 'error' ? (
        <>
          <p class="note" style="color:var(--clay)">
            {note}
          </p>
          <div style="display:grid;gap:var(--sp-2);margin-top:var(--sp-3)">
            <button class="btn" type="button" onClick={() => navigate('log')}>
              手动记这一餐
            </button>
            <button class="btn ghost" type="button" onClick={() => void capture()}>
              再试一次
            </button>
            <button class="btn ghost" type="button" onClick={() => navigate('aisetup')}>
              去 AI 设置
            </button>
          </div>
        </>
      ) : null}

      {note && phase === 'confirm' ? <p class="cap">{note}</p> : null}
    </div>
  );
}
