import { describe, expect, it } from 'vitest'
import { extractFixedDetailHtml } from '../src/detail-source.ts'

describe('extractFixedDetailHtml', () => {
  it('extracts the fixed 32r detail fields and preserves intentional blanks', () => {
    const fields = extractFixedDetailHtml(`
      <html><head>
        <title>绵羊村的恬静时光最新版下载-绵羊村的恬静时光官方版下载 v1.5.05安卓版 - 3322软件站</title>
        <meta name="keywords" content="绵羊村的恬静时光最新版,绵羊村的恬静时光官方版">
      </head><body>
        <div class="mob_del_name"><h1>绵羊村的恬静时光最新版</h1></div>
        <div class="mobdet_pic"><img src="//img.32r.com/logo/app.png"></div>
        <div id="snapShotWrap"><div class="snopshot"><img src="//img.32r.com/uppic/one.jpg"></div><div class="snopshot"><img data-src="/uppic/two.png"></div><div class="snopshot"><img src="//img.32r.com/uppic/one.jpg"></div></div>
        <div class="comm_itembox" id="xqjs"><div class="des"><div class="xbrecBox">推荐语</div><p>软件正文</p><img data-src="//img.32r.com/content/one.jpg"></div></div>
        <ul class="p_sfSum">
          <li><em>版本：</em><span>v1.5.05</span></li><li><em>大小：</em><span>75.87M</span></li>
          <li><em>类别：</em><div><a>经营养成</a></div></li><li><em>MD5：</em><span>112D12DD594BBC59D9FCC819382AEA99</span></li>
          <li><em>包名：</em><span>jp.co.successcorp.HitsujiApp</span></li><li><em>厂商：</em><span>SUCCESS Corporation</span></li>
        </ul>
      </body></html>
    `, 'https://www.32r.com/app/108278.html')

    expect(fields).toEqual({
      title: '绵羊村的恬静时光最新版下载-绵羊村的恬静时光官方版下载 v1.5.05安卓版',
      seokeyword: '绵羊村的恬静时光最新版,绵羊村的恬静时光官方版',
      apptitle: '绵羊村的恬静时光最新版', thumb: 'https://img.32r.com/logo/app.png', keywords: '',
      contenturl: 'https://www.32r.com/app/108278.html', apkname: '', apkpgname: 'jp.co.successcorp.HitsujiApp',
      md5value: '112D12DD594BBC59D9FCC819382AEA99', product: 'SUCCESS Corporation', version: 'v1.5.05',
      filesize: '75.87', byteType: 'M', bah: '', catType: '经营养成',
      photos: 'https://img.32r.com/uppic/one.jpg,https://www.32r.com/uppic/two.png',
      content: '<p>软件正文</p><img src="https://img.32r.com/content/one.jpg">',
    })
  })
})
