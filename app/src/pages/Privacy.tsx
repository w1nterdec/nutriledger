import { navigate } from '../router';

const ROWS: { title: string; body: string }[] = [
  {
    title: '手机本地数据库',
    body: '日记、自建食物、目标与设置只存在这台手机的应用私有目录。无账号、无云端、无遥测。',
  },
  {
    title: '备份文件',
    body: '导出时你自己选口令加密（AES-256-GCM，PBKDF2 21 万次），文件存到你选的位置；app 不代传、不留副本。',
  },
  {
    title: 'AI 识别（默认关闭）',
    body: '开启后只上传你选的处理后照片（已剥离 EXIF、不含定位），发往你自己填的 AI 服务端点；不上传日记、不上传食物库、不上传 Key。',
  },
  {
    title: '系统权限',
    body: 'INTERNET（AI 识别要联网）。安全存储插件在部分 Android 版本会带生物识别/指纹权限，仅用于 Key 的硬件级保护；不申请相机、定位、通讯录、相册全库权限。',
  },
  {
    title: '删除全部数据',
    body: '「我的」页删除全部数据会清空本地库与 AI Key（KeyStore 里的 nutriledger.ai.key），不可撤销。',
  },
  {
    title: '拍照与相册',
    body: '只走系统选图，不申请相机以外的权限、不读取整本相册、不请求定位。',
  },
];

export function Privacy() {
  return (
    <div class="page">
      <div class="title-row">
        <div>
          <div class="eyebrow">数据去向</div>
          <h1 class="title">你的数据</h1>
        </div>
        <button class="cap" type="button" onClick={() => navigate('mine')}>
          返回
        </button>
      </div>
      <div class="rule" />

      <div>
        {ROWS.map((row) => (
          <div class="entry" key={row.title} style="align-items:flex-start;flex-direction:column;gap:var(--sp-1)">
            <span class="list">{row.title}</span>
            <span class="cap" style="text-align:left;white-space:normal">
              {row.body}
            </span>
          </div>
        ))}
      </div>

      <p class="note">
        一句话：不点导出就没有文件离开手机；不开启 AI 就没有照片离开手机。
      </p>
    </div>
  );
}
