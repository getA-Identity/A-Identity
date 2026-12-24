/**
 * Blog content. Plain data so the index and post pages stay simple and the copy
 * follows the same rules as the rest of the site: plain words, short sentences, plain punctuation. A post's scene is chosen
 * by its topic and slug (see components/blog/covers.ts).
 */

export type BlogSection = { heading: string; body: string[] }

export type BlogAuthor = { name: string; role: string }

/** The parts of a post that change between languages. Everything else (slug,
 *  accent, seed, date) is deliberately shared so the two versions stay one post
 *  with two renderings rather than drifting into two separate articles. */
export type BlogTranslation = {
  title: string
  excerpt: string
  /** What search results and shared links show: whole sentences, at most 155 characters. */
  description: string
  chain: string
  readingTime: string
  sections: BlogSection[]
}

export type BlogPost = {
  slug: string
  title: string
  excerpt: string
  /** What search results and shared links show: whole sentences, at most 155 characters. */
  description: string
  /** Topic label shown as a chip. */
  chain: string
  /** Not drawn any more: a cover takes its ground from components/blog/covers.ts. */
  accent: string
  date: string
  readingTime: string
  /** The body is written for somebody who builds this, with the exact names. The title and the
   *  excerpt are for everybody: the excerpt stands at the top of the post as "In short". */
  forDevelopers?: true
  seed: number
  author: BlogAuthor
  sections: BlogSection[]
  /** Turkish rendering. Absent means this post has not been translated yet, and
   *  the Turkish index simply will not list it rather than showing English copy
   *  under a Turkish URL, which is the thing that gets a site penalised. */
  tr?: BlogTranslation
}

export type Lang = 'en' | 'tr'

/** A post as it should render in one language. Falls back to nothing: callers
 *  check `hasTranslation` first, because a half-translated page is worse than
 *  an absent one for both readers and search engines. */
export function localized(post: BlogPost, lang: Lang): BlogTranslation {
  if (lang === 'tr' && post.tr) return post.tr
  return {
    title: post.title,
    excerpt: post.excerpt,
    description: post.description,
    chain: post.chain,
    readingTime: post.readingTime,
    sections: post.sections,
  }
}

export const hasTranslation = (post: BlogPost, lang: Lang): boolean =>
  lang === 'en' ? true : Boolean(post.tr)

/** Posts available in a language, newest first as authored. */
export const postsIn = (lang: Lang): BlogPost[] => POSTS.filter((p) => hasTranslation(p, lang))

const AYLAR: Record<string, string> = { Jan: 'Oca', Feb: 'Şub', Mar: 'Mar', Apr: 'Nis', May: 'May', Jun: 'Haz', Jul: 'Tem', Aug: 'Ağu', Sep: 'Eyl', Oct: 'Eki', Nov: 'Kas', Dec: 'Ara' }

/** The date as it is written in one language: "Sep 16, 2026" is "16 Eyl 2026" in Turkish. Taken
 *  apart by hand, so the saved page and the first render can never disagree about it. */
export function postDate(post: BlogPost, lang: Lang): string {
  const m = lang === 'tr' ? post.date.match(/^([A-Z][a-z]{2}) (\d+), (\d{4})$/) : null
  return m ? `${m[2]} ${AYLAR[m[1]] ?? m[1]} ${m[3]}` : post.date
}

/** The path a post lives at in a given language. */
export const postPath = (slug: string, lang: Lang): string =>
  lang === 'tr' ? `/tr/blog/${slug}` : `/blog/${slug}`

/**
 * hreflang alternates for a post. Every version lists every version including
 * itself; an incomplete cluster is ignored wholesale rather than partially
 * honoured. `x-default` points at English as the version to serve when no
 * language matches.
 */
export function alternatesFor(post: BlogPost): { hreflang: string; href: string }[] {
  const base = 'https://a-identity.xyz'
  const out = [
    { hreflang: 'en', href: `${base}/blog/${post.slug}` },
    { hreflang: 'x-default', href: `${base}/blog/${post.slug}` },
  ]
  if (post.tr) out.splice(1, 0, { hreflang: 'tr', href: `${base}/tr/blog/${post.slug}` })
  return out
}

/** Team bylines; posts rotate between the two tracks. */
export const AUTHORS = {
  protocol: { name: 'A-Identity Team', role: 'Protocol Engineering' },
  devrel: { name: 'A-Identity Team', role: 'Developer Relations' },
} as const

export const POSTS: BlogPost[] = [
  {
    slug: 'arc-mainnet-day-one',
    title: 'Day one on Arc: an agent, a budget, real money',
    excerpt:
      'Arc is Circle\'s network where the payment and the network fee are both in digital dollars (USDC). It opened to everyone on September 16, 2026. The same day we registered our agent there, gave it a small vault with real money and took the first payments for our checks. Those first payments were our own, and two parts of the product still ran on test money.',
    description:
      'On the day Arc opened we gave our agent a small vault with real money and took the first payments for our checks. Those payments were our own.',
    chain: 'Arc',
    accent: '#3B1B6E',
    date: 'Sep 16, 2026',
    readingTime: '5 min read',
    forDevelopers: true,
    seed: 19,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'The network opened, so we moved in',
        body: [
          'Circle opened Arc Mainnet to the public on September 16. Arc is a chain where the gas token is USDC itself, finality is deterministic and under a second, and Circle Gateway, CCTP and nanopayments are there from the first block. For a product whose whole job is to answer one question before an agent pays, should it pay this counterparty, that is the most natural home it could have.',
          'Arc was where A-Identity started, on testnet. The same day mainnet opened, we moved the parts that handle real money onto it, and every step below has a transaction you can open at a-identity.xyz/proof/arc.',
        ],
      },
      {
        heading: 'Funding a chain that had no gas of ours',
        body: [
          'A new network has a chicken and egg problem: every write needs gas, and on Arc the gas is USDC we did not hold there yet. We burned native USDC on Base through CCTP V2 with Circle\'s Forwarding Service attached. Circle attested the burn and broadcast the mint on Arc for us, paying the destination gas out of the transfer. 1.012 USDC left Base and 0.945 arrived on Arc sixteen seconds after the burn receipt, with nothing of ours signing on the Arc side.',
        ],
      },
      {
        heading: 'Agent number zero',
        body: [
          'Arc Mainnet carries the canonical ERC-8004 identity and reputation registries, the same family Base and Arbitrum One share. We checked that the hard way, by reading each proxy\'s implementation slot and matching the implementation code against Base, because a small proxy at a familiar address proves nothing on its own. Then we registered, and our agent became token #0, the first mint on that registry. Our oracle anchored its reputation right after.',
        ],
      },
      {
        heading: 'A budget the contract enforces',
        body: [
          'The AgentSpendPolicy vault is the contract that gives an agent a budget it cannot exceed. On Arc Mainnet it held real USDC under a 1 USDC daily cap and a 0.25 USDC auto-approve line. It paid 0.01 inside its policy, and when we asked it to pay 0.50 the contract refused with its own typed error in simulation, before anything was broadcast. (Added 2026-11-04: that refusal was a simulation, so it left no transaction. On 2026-11-01 a 0.50 payment was mined and the vault reverted it on chain, tx 0x134de0b2e18b516d2fb3eda456201d741a089d79dcdc827d77b83e60afd6cb72.) (Added 2026-11-11: the founder emptied this vault on 2026-11-11, tx 0xaa4714de40e7b0f47736b13df013e770fa52e569f3b5fc3568559194282913d1, and it is retired: its owner is the former operating wallet, an address A-Identity retired that day, and the contract has no owner transfer.)',
        ],
      },
      {
        heading: 'Two ways to get paid, both in USDC',
        body: [
          'Trust checks now sell on Arc Mainnet through two x402 rails. With Circle Gateway nanopayments the buyer signs against its Gateway balance, Circle credits the call at once and settles on-chain in a batch, and nobody pays gas. With our own EIP-3009 facilitator the buyer signs a transfer and we broadcast it. That settlement measured 87165 gas, and because the gas is USDC that is an exact 0.0148 dollars with no price feed involved, which is where the 0.03 settlement fee comes from.',
          'One thing broke on the way, and it was ours. Our gas ceiling was a single number sized for ether, and on a chain whose gas is a dollar it refused the first settlement before broadcasting. Nothing moved. The ceiling now follows the unit of the chain it guards.',
        ],
      },
      {
        heading: 'What is still on testnet',
        body: [
          'Escrow and KYA anchoring still run on Arc testnet. Arc Mainnet does carry the ERC-8004 ValidationRegistry, but we have not wired it, so KYA is not anchored there, and the reference escrow contract Arc documents has no code on mainnet. (Corrected 2026-11-01: this paragraph first said the ValidationRegistry was not on mainnet.) The first payments on mainnet were our own and the ledger labels them internal, and while Arc described its mainnet explorer as permissioned at launch, its pages now open to anyone in a browser; only the explorer\'s JSON API turns scripts away. Start at a-identity.xyz/arc and click anything.',
        ],
      },
    ],
    tr: {
      title: 'Arc\'ta ilk gün: bir ajan, bir bütçe, gerçek para',
      excerpt:
        'Arc, Circle\'ın ağı. Hem ödeme hem ağ ücreti orada dijital dolarla (USDC) yapılıyor. 16 Eylül 2026\'da herkese açıldı. Aynı gün ajanımızı oraya kaydettik, içinde gerçek para olan küçük bir kasa verdik ve kontrollerimiz için ilk ödemeleri aldık. O ilk ödemeler bizimdi ve ürünün iki parçası hâlâ deneme parasıyla çalışıyordu.',
      description:
        'Arc\'ın açıldığı gün ajanımıza içinde gerçek para olan küçük bir kasa verdik ve kontrollerimiz için ilk ödemeleri aldık. O ödemeler bizimdi.',
      chain: 'Arc',
      readingTime: '5 dk okuma',
      sections: [
        {
          heading: 'Ağ açıldı, biz de taşındık',
          body: [
            'Circle, Arc Mainnet\'i 16 Eylül\'de herkese açtı. Arc, gas tokeninin bizzat USDC olduğu, kesinleşmenin deterministik ve bir saniyenin altında olduğu, Circle Gateway, CCTP ve nanopayments\'in ilk bloktan itibaren hazır olduğu bir zincir. Tek işi bir ajan ödeme yapmadan önce "bu karşı tarafa ödemeli mi" sorusunu yanıtlamak olan bir ürün için bundan daha doğal bir ev olamaz.',
            'A-Identity, Arc\'ta testnet üzerinde başladı. Mainnet\'in açıldığı gün gerçek parayla çalışan parçaları oraya taşıdık ve aşağıdaki her adımın a-identity.xyz/proof/arc adresinde açabileceğiniz bir işlemi var.',
          ],
        },
        {
          heading: 'Bizim gas\'ımız olmayan bir zinciri fonlamak',
          body: [
            'Yeni bir ağın tavuk yumurta sorunu var: her yazma işlemi gas ister ve Arc\'ta gas, orada henüz tutmadığımız USDC\'dir. Base\'deki native USDC\'yi, Circle\'ın Forwarding Service\'i ekli olarak CCTP V2 ile yaktık. Circle yakımı onayladı ve Arc tarafındaki mint işlemini bizim yerimize yayınladı, hedef zincirin gas\'ını da transferden karşıladı. Base\'den 1.012 USDC çıktı, yakım makbuzundan on altı saniye sonra Arc\'a 0.945 USDC ulaştı ve Arc tarafında bizim hiçbir anahtarımız imza atmadı.',
          ],
        },
        {
          heading: 'Sıfır numaralı ajan',
          body: [
            'Arc Mainnet, Base ve Arbitrum One ile aynı aileden kanonik ERC-8004 kimlik ve itibar kayıtlarını taşıyor. Bunu zor yoldan doğruladık: her proxy\'nin implementation slot\'unu okuyup implementation kodunu Base\'dekiyle karşılaştırdık, çünkü tanıdık bir adresteki küçük bir proxy tek başına hiçbir şey kanıtlamaz. Sonra kaydolduk ve ajanımız o kayıt defterinin ilk mint\'i olan 0 numaralı token oldu. Oracle\'ımız hemen ardından itibarını zincire yazdı.',
          ],
        },
        {
          heading: 'Kontratın uyguladığı bir bütçe',
          body: [
            'AgentSpendPolicy kasası, bir ajana aşamayacağı bir bütçe veren kontrattır. Arc Mainnet\'te 1 USDC günlük limit ve 0.25 USDC otomatik onay sınırı altında gerçek USDC tutuyordu. Sınırların içinde 0.01 ödedi, 0.50 ödemesini istediğimizde ise kontrat simülasyonda, hiçbir şey yayınlanmadan kendi tipli hatasıyla reddetti. (2026-11-04 notu: bu ret bir simülasyondu ve işlem bırakmadı. 2026-11-01\'de 0.50\'lik bir ödeme zincire yazıldı ve kasa onu zincirde geri çevirdi, tx 0x134de0b2e18b516d2fb3eda456201d741a089d79dcdc827d77b83e60afd6cb72.) (2026-11-11 notu: kurucu bu kasayı 2026-11-11\'de boşalttı, tx 0xaa4714de40e7b0f47736b13df013e770fa52e569f3b5fc3568559194282913d1, ve kasa artık kullanımda değil: sahibi, A-Identity\'nin o gün kullanımdan kaldırdığı eski operasyon cüzdanı, ve kontratta sahiplik devri yok.)',
          ],
        },
        {
          heading: 'İki ödeme yolu, ikisi de USDC',
          body: [
            'Güven sorguları artık Arc Mainnet\'te iki x402 yolu üzerinden satılıyor. Circle Gateway nanopayments ile alıcı Gateway bakiyesine karşı imza atar, Circle çağrıyı anında kredilendirir ve zincirde toplu olarak yerleştirir; kimse gas ödemez. Kendi EIP-3009 facilitator\'ımızla alıcı bir transfer imzalar, biz yayınlarız. O settlement 87165 gas ölçtü ve gas USDC olduğu için bu, fiyat beslemesi gerektirmeyen tam 0.0148 dolardır; 0.03\'lük settlement ücreti de buradan gelir.',
            'Yolda bir şey bozuldu ve hata bizimdi. Gas tavanımız ether için boyutlanmış tek bir sayıydı ve gas\'ın dolar olduğu bir zincirde ilk settlement\'ı yayınlamadan reddetti. Hiçbir şey hareket etmedi. Tavan artık koruduğu zincirin birimini takip ediyor.',
          ],
        },
        {
          heading: 'Hâlâ testnet\'te olanlar',
          body: [
            'Escrow ve KYA bağlama hâlâ Arc testnet\'te çalışıyor. Arc Mainnet\'te ERC-8004 ValidationRegistry de var, ama biz onu henüz bağlamadık, bu yüzden KYA mainnet\'te zincire bağlanmıyor; Arc\'ın referans escrow kontratının ise mainnet\'te kodu yok. (2026-11-01 düzeltmesi: bu paragraf önce ValidationRegistry\'nin mainnet\'te olmadığını söylüyordu.) Mainnet\'teki ilk ödemeler bizimdi ve kayıt defteri onları internal olarak etiketliyor. Arc, mainnet explorer\'ını açılışta yetkili erişimli olarak tanımlıyordu; sayfaları artık tarayıcıda herkese açık, yalnızca explorer\'ın JSON API\'si betikleri geri çeviriyor. a-identity.xyz/arc adresinden başlayın ve herhangi bir şeye tıklayın.',
          ],
        },
      ],
    },
  },
  {
    slug: 'x402-on-algorand-gasless-agent-payments',
    title: 'Algorand: pay without a network fee',
    excerpt:
      'On Algorand an agent can buy one of our checks and pay no network fee: it signs the payment, and a payment service carries the fee. We bought each of our four checks once with real money to show that it works. Both sides of those first payments were ours, so they show that paying works, not that anybody wants to buy.',
    description:
      'On Algorand an agent can buy our checks without paying a network fee. We tried all four with real money. Both sides of those payments were ours.',
    chain: 'Algorand',
    accent: '#3B4149',
    date: 'Aug 30, 2026',
    readingTime: '6 min read',
    forDevelopers: true,
    seed: 18,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'The buyer pays nothing, and that is the whole point',
        body: [
          'Every payment rail we run starts from the same requirement: the agent doing the buying should sign, and someone else should carry the transaction. On the EVM chains that takes EIP-3009, a per-token standard the token contract has to implement. On Stellar it takes a Soroban authorization entry. Algorand turned out to have the cleanest answer of the three, because it is built into the protocol itself: transactions travel in atomic groups, and the network only checks that the fees of the WHOLE group cover its cost.',
          'So the agent signs a USDC transfer with a fee of exactly zero, a fee-payer transaction joins it in the same group, and the group either lands together or not at all. The buyer needs USDC and nothing else: no ALGO for gas, no wrapped anything, no approval dance. When the x402 challenge comes back with a price, the whole checkout is one signature.',
          'That is what x402 v2 calls the exact scheme on AVM, and it is live on this product today: GET any tool under /api/x402/algorand/tools and the 402 that answers carries the price, the asset and exactly what to sign.',
        ],
      },
      {
        heading: 'Four tools, four mainnet receipts',
        body: [
          'We turned the rail on and bought from ourselves the same day, once per tool, because a price list is a claim and a receipt is a fact. verify_agent settled for 0.001 USDC in transaction YNNA54CX, round 64547231. reputation_score followed at 0.002, risk_check at 0.005, agent_passport at 0.01. Four tools, four transactions on Algorand mainnet, each one a fee-zero transfer signed by the buyer and carried by the facilitator.',
          'The production deployment sells the same way: its first durable settlement is already in the log, and the whole trail, from the Stellar treasury that funded the operating accounts to the sale itself, is published at a-identity.xyz/proof/algorand with every transaction linked.',
          'Both sides of those first payments are ours, and the proof page says so in its own caveats. They are evidence the rail works end to end, not evidence of demand; demand is what the receipts make it possible to earn.',
        ],
      },
      {
        heading: 'No payment counts until we read it ourselves',
        body: [
          'Settlement on this rail runs through the GoPlausible facilitator, the one the Algorand ecosystem standardized on. We still refuse to outsource the truth. Before the facilitator sees a payment group, we decode every transaction in it locally: the right asset, the right recipient, the right amount, nothing rekeying an account, nothing closing one out. And after the facilitator reports success, nothing is served until our own indexer read returns the transfer with a confirmed round and matching fields.',
          'A facilitator saying settled is a claim about their process. The indexer read is a fact about the ledger. The gap between those two sentences is where paid services quietly become trust-me services, and this rail was built to never cross it.',
        ],
      },
      {
        heading: 'The same budget, in a third language',
        body: [
          'The AgentSpendPolicy vault, the contract that gives an agent a budget it cannot exceed, now exists in Solidity, in Rust for Soroban, and in Algorand Python. Application 3688854723 holds real USDC on Algorand mainnet under the same rules as its siblings: one USDC per UTC day, 0.25 per payment, an allowlist, a freeze switch, and no update, delete or owner-transfer path. The constructor ran once and the rules are permanent.',
          'We walked it through the same ladder the Stellar releases record. An under-limit payment of 0.05 USDC settled. A 0.50 attempt was refused with the contract\'s own ABOVE_AUTO_APPROVE. Frozen, the operator was refused with FROZEN while the owner paid through, and the day counter read back exactly 0.06 spent. On Algorand a refusal fails in simulation and never reaches the ledger, so refusals have no transaction hash; what makes them typed is the committed ARC-56 source map, which resolves the failing program counter to the assert label, reproducible by anyone against the live app for free.',
        ],
      },
      {
        heading: 'What this unlocks',
        body: [
          'Algorand named 2026 the year of agentic commerce, and the pieces fit ours with almost no translation: their facilitator moves the money, our oracle answers whether the counterparty deserves it, and the vault enforces what the answer is allowed to cost. An agent on Algorand can now check an identity, read a reputation, screen a risk and fetch a passport, each for less than a cent, each gasless, each settled in the dollar it already holds.',
          'The registry entry, the code, the receipts and every caveat are public. Start at a-identity.xyz/proof/algorand and click anything; that is what it is for.',
        ],
      },
    ],
    tr: {
      title: 'Algorand: ağ ücreti olmadan ödeme',
      excerpt:
        'Algorand\'da bir ajan kontrollerimizden birini ağ ücreti ödemeden satın alabiliyor: ödemeyi imzalıyor, ücreti bir ödeme servisi üstleniyor. Çalıştığını göstermek için dört kontrolümüzün her birini gerçek parayla birer kez satın aldık. O ilk ödemelerin iki tarafı da bizdik; yani ödemenin çalıştığını gösteriyorlar, birinin satın almak istediğini değil.',
      description:
        'Algorand\'da bir ajan kontrollerimizi ağ ücreti ödemeden satın alabiliyor. Dördünü de gerçek parayla denedik. Ödemelerin iki tarafı da bizdik.',
      chain: 'Algorand',
      readingTime: '6 dk okuma',
      sections: [
        {
          heading: 'Alıcı hiçbir şey ödemiyor ve mesele tam olarak bu',
          body: [
            'Çalıştırdığımız her ödeme rayı aynı gereksinimle başlar: satın alan ajan imzalamalı, işlemi başkası taşımalı. EVM zincirlerinde bu, token kontratının uygulaması gereken EIP-3009 standardını gerektirir. Stellar\'da bir Soroban yetki girdisi gerekir. Algorand üçünün içinde en temiz cevaba sahip çıktı, çünkü bu özellik protokolün kendisinde: işlemler atomik gruplar halinde yolculuk eder ve ağ yalnızca TÜM grubun ücretlerinin maliyeti karşılayıp karşılamadığına bakar.',
            'Yani ajan, ücreti tam olarak sıfır olan bir USDC transferi imzalar; aynı gruba bir ücret ödeyici işlem katılır ve grup ya birlikte yerleşir ya da hiç yerleşmez. Alıcının USDC\'den başka hiçbir şeye ihtiyacı yoktur: gaz için ALGO yok, sarılmış hiçbir şey yok, onay dansı yok. x402 sorgusu fiyatla döndüğünde tüm ödeme tek bir imzadır.',
            'x402 v2\'nin AVM üzerindeki exact şeması budur ve bugün bu üründe canlıdır: /api/x402/algorand/tools altındaki herhangi bir araca GET atın; dönen 402, fiyatı, varlığı ve tam olarak neyin imzalanacağını taşır.',
          ],
        },
        {
          heading: 'Dört araç, dört mainnet makbuzu',
          body: [
            'Rayı açtık ve aynı gün kendimizden satın aldık, her araç için bir kez; çünkü fiyat listesi bir iddiadır, makbuz bir gerçektir. verify_agent 0.001 USDC\'ye YNNA54CX işlemiyle 64547231 numaralı turda yerleşti. reputation_score 0.002 ile, risk_check 0.005 ile, agent_passport 0.01 ile onu izledi. Dört araç, Algorand mainnet\'inde dört işlem; her biri alıcının imzaladığı, facilitator\'ın taşıdığı ücret-sıfır bir transfer.',
            'Üretim dağıtımı da aynı şekilde satıyor: ilk kalıcı settlement kaydı çoktan logda ve Stellar hazinesinden satışın kendisine kadar tüm iz, her işlem linklenmiş halde a-identity.xyz/proof/algorand adresinde yayında.',
            'O ilk ödemelerin iki tarafı da bizim ve kanıt sayfası bunu kendi çekince satırlarında söylüyor. Bunlar rayın uçtan uca çalıştığının kanıtı, talebin kanıtı değil; talep, makbuzların kazanılmasını mümkün kıldığı şeydir.',
          ],
        },
        {
          heading: 'Biz kendimiz okumadan hiçbir ödeme sayılmaz',
          body: [
            'Bu rayda settlement, Algorand ekosisteminin standardı haline gelen GoPlausible facilitator üzerinden akar. Yine de gerçeği dışarıya emanet etmeyi reddediyoruz. Facilitator bir ödeme grubunu görmeden önce içindeki her işlemi yerel olarak çözeriz: doğru varlık, doğru alıcı, doğru tutar, hiçbir işlemin bir hesabı yeniden anahtarlamaması, hiçbirinin bir hesabı kapatmaması. Ve facilitator başarı bildirdikten sonra bile, kendi indexer okumamız transferi onaylanmış bir turla ve eşleşen alanlarla döndürmeden hiçbir şey servis edilmez.',
            'Facilitator\'ın yerleşti demesi kendi süreci hakkında bir iddiadır. Indexer okuması defter hakkında bir gerçektir. Bu iki cümle arasındaki boşluk, ücretli servislerin sessizce bana-güven servislerine dönüştüğü yerdir ve bu ray o çizgiyi asla geçmemek için inşa edildi.',
          ],
        },
        {
          heading: 'Aynı bütçe, üçüncü dilde',
          body: [
            'Bir ajana aşamayacağı bir bütçe veren kontrat olan AgentSpendPolicy kasası artık Solidity\'de, Soroban için Rust\'ta ve Algorand Python\'da yaşıyor. 3688854723 numaralı uygulama, Algorand mainnet\'inde kardeşleriyle aynı kurallar altında gerçek USDC tutuyor: UTC günü başına bir USDC, ödeme başına 0.25, bir izin listesi, bir dondurma anahtarı; güncelleme, silme ya da sahip devri yolu yok. Kurucu bir kez çalıştı ve kurallar kalıcı.',
            'Onu Stellar sürümlerinin kaydettiği merdivenin aynısından geçirdik. 0.05 USDC\'lik limit altı ödeme yerleşti. 0.50\'lik deneme kontratın kendi ABOVE_AUTO_APPROVE hatasıyla reddedildi. Donmuşken operatör FROZEN ile reddedilirken sahip ödemeyi geçirdi ve gün sayacı tam olarak 0.06 harcanmış okundu. Algorand\'da bir ret simülasyonda gerçekleşir ve deftere hiç ulaşmaz; retleri tipli yapan şey, başarısız program sayacını assert etiketine çözen ve herkesin canlı uygulamaya karşı bedavaya yeniden üretebileceği commit\'lenmiş ARC-56 kaynak haritasıdır.',
          ],
        },
        {
          heading: 'Bunun açtığı kapı',
          body: [
            'Algorand 2026\'yi agentic commerce yılı ilan etti ve parçalar bizimkilerle neredeyse çevirisiz oturuyor: onların facilitator\'ı parayı taşıyor, bizim oracle karşı tarafın bunu hak edip etmediğini söylüyor ve kasa cevabın neye mal olabileceğini zincirde zorluyor. Algorand\'daki bir ajan artık bir kimliği doğrulayabilir, bir itibarı okuyabilir, bir riski tarayabilir ve bir pasaport çekebilir; her biri bir sentten ucuza, her biri ağ ücreti olmadan, her biri zaten elinde tuttuğu dolarla.',
            'Registry girdisi, kod, makbuzlar ve her çekince kamuya açık. a-identity.xyz/proof/algorand adresinden başlayın ve herhangi bir şeye tıklayın; varlık sebebi bu.',
          ],
        },
      ],
    },
  },
  {
    slug: 'a-budget-an-agent-cannot-exceed',
    title: 'Give an agent a budget it cannot go over',
    excerpt:
      'An agent that can pay can also pay too much. So we put its money in a vault: a locked box with a limit for the day, a limit for one payment and a list of who may be paid. The Stellar network holds the agent to those limits, not our server. This post shows the vault refusing payments with test money. The vault with real money is small on purpose, and it has not been audited.',
    description:
      'A vault is a locked box with limits for an agent\'s money. Here it refuses payments with test money. The one with real money has not been audited.',
    chain: 'Stellar',
    accent: '#E0B23C',
    date: 'Aug 24, 2026',
    readingTime: '6 min read',
    forDevelopers: true,
    seed: 17,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'The problem with handing an agent a key',
        body: [
          'Once software holds a key that can move money, every bad prompt, every bug and every compromise is a payment. This is not a hypothetical failure mode, it is the default one.',
          'The usual answer is a check in the application: before sending, ask the server whether this payment is allowed. That works right up to the moment something goes around it. A compromised agent, a second code path, a direct call to the token, and the limit turns out never to have been a limit. It was a suggestion, running on a machine you were trusting.',
          'Stellar already has the pieces an agent needs to pay for things: native USDC, fees small enough that per-call pricing is not absurd, and x402 for buying an API without an account or a card. What it did not have was a way to cap what that agent may spend, enforced by the ledger rather than by a server.',
        ],
      },
      {
        heading: 'The vault, in one paragraph',
        body: [
          'We deployed a Soroban contract on Stellar testnet that holds the agent\'s USDC. The agent no longer holds the money. It holds permission to ask the vault to pay.',
          'The vault knows two parties. A human owner, who sets the rules, can freeze everything and can withdraw, and an agent operator, which may only call pay and only inside those rules. The contract refuses to let one address be both, so a single stolen key cannot both spend past the policy and rewrite the policy.',
          'Four rules run on every payment: a cap for the day, a ceiling on any single payment, a list of who may be paid at all, and a freeze switch. A payment that breaks one of them does not get flagged for review. It does not happen.',
        ],
      },
      {
        heading: 'Why the ledger and not the server',
        body: [
          'The distinction sounds academic and is not. A check on your server is enforced by whoever is running that server. A check in the contract is enforced by the network, including against the person who wrote the agent.',
          'Concretely, the vault moves its own balance. There is no allowance the agent can quietly raise, no admin endpoint that skips the gate, and no upgrade entrypoint on the deployed contract to add one later. It was deployed immutable on purpose: the rules it shipped with are the only rules it will ever have.',
          'That cost is real and worth stating. A bug in it cannot be patched, only replaced by a new vault the owner moves the funds into. We took the trade, because a guardrail with an upgrade button is a guardrail with a back door.',
        ],
      },
      {
        heading: 'What actually happened on testnet',
        body: [
          'The vault was funded with 15 USDC and given a 10 USDC cap for the day and a 2 USDC ceiling on any single payment.',
          'A 1 USDC payment from the agent settled and is in the ledger, transaction 3da74634. A payment past the day\'s cap was refused with a typed error, Error(Contract, #5), which is the vault saying DailyCapExceeded, transaction 12df418f.',
          'Six days later, on 2026-08-21, the owner froze the vault, paid an address that was not on the allowlist through the owner path while it was still frozen, and unfroze it again. All three are on the ledger. That override is deliberate rather than a hole: the human path is meant to work exactly when the agent path does not. It still counted against the day\'s cap, so the owner bypasses the gates and not the budget.',
        ],
      },
      {
        heading: 'The honest bit about refusals',
        body: [
          'Most of the refusals have no transaction hash at all, and that is worth explaining before anyone counts it as a gap in the evidence.',
          'On Soroban a call is simulated before it is submitted. When the vault says no, the answer comes back during simulation and nothing is ever sent to the network. A refused payment normally leaves no trace, which is good engineering and inconvenient evidence.',
          'To produce one refusal a reviewer can actually open, the limit was tightened while a payment was in flight, so it failed at apply time instead of during simulation. That is not a stunt for the demo. It is precisely the race a real agent hits when a human lowers a limit while the agent is mid-purchase.',
        ],
      },
      {
        heading: 'How it meets x402, the payment rail',
        body: [
          'x402 is the part where an agent buys an API call without a subscription. It requests a resource, gets HTTP 402 back with a price and an address, pays, and asks again with the payment attached.',
          'Wiring the two together means the purchase money leaves the vault rather than the agent\'s own wallet. The seller has to be on the allowlist, the price has to sit under the ceiling, and the day has to have room left. All of that runs before any transaction exists.',
          'One such purchase is on the ledger, transaction fab5c864. The same call aimed at a seller who was not on the allowlist was refused with Error(Contract, #3), PayeeNotAllowed, and produced no transaction, for the reason in the previous section.',
          'The buyer also paid no network fee. Horizon records the 22,973 stroop fee against our operator account rather than the buyer\'s, which is what gasless means when you can look it up instead of taking our word for it.',
        ],
      },
      {
        heading: 'What we are not claiming',
        body: [
          'Mainnet, and deliberately small. The vault is live on Stellar pubnet at CB5LYXFKKTKDDSCM6JO6C4GNRQUFBGSLYDET6Q56JNFJQSMBKH6KWSYP, its owner is a 2-of-3 multisig, and the x402 rail settled its first mainnet sale there on 2026-08-27. What that does not buy is scale: the daily cap is one dollar, both sides of that first sale were ours, and the proof page says so rather than leaving it as a silence for someone to misread.',
          'Not audited. There are 108 unit tests, and separately a runner that deletes each safety check in turn and requires the suite to go red. That second part carries more weight than the count: a green suite proves the contract passes its tests, and only the deletion runner proves the tests would notice if the contract stopped being safe. It is still not an audit and we will not call it one.',
          'No agent identity on Stellar yet. The agent\'s passport lives on an EVM chain and is referenced from here, because there is no Soroban registry to anchor it in. The spending guardrail shipped before the identity layer, which is the opposite of the order we expected and is fine: a cap the ledger enforces is useful even against an agent nobody has vouched for.',
        ],
      },
      {
        heading: 'Where to look',
        body: [
          'Every transaction named here is on stellar.expert on testnet, and the full list, with what each one is supposed to prove, is on our Stellar proof page. That page re-reads the chain when you load it and checks the contract is still there, rather than replaying an answer we saved earlier.',
          'The contract source is in the public repo under soroban/contracts/agent-spend-policy, together with the tests and the runner that deletes the guards.',
        ],
      },
    ],
    tr: {
      title: 'Ajana aşamayacağı bir bütçe verin',
      excerpt:
        'Ödeme yapabilen bir ajan fazla ödeme de yapabilir. Bu yüzden parasını bir kasaya koyduk: günlük limiti, tek ödeme limiti ve kime ödeme yapılabileceğinin listesi olan kilitli bir kutu. Bu limitleri bizim sunucumuz değil, Stellar ağı uyguluyor. Bu yazı kasanın deneme parasıyla ödemeleri nasıl reddettiğini gösteriyor. Gerçek para olan kasa bilerek küçük ve bağımsız bir denetimden geçmedi.',
      description:
        'Kasa, ajanın parası için limitleri olan kilitli bir kutu. Burada deneme parasıyla ödemeleri reddediyor. Gerçek para olan kasa denetimden geçmedi.',
      chain: 'Stellar',
      readingTime: '6 dk okuma',
      sections: [
        {
          heading: 'Ajana anahtar vermenin problemi',
          body: [
            'Bir yazılım para hareket ettirebilen bir anahtarı eline aldığı anda, her kötü prompt, her hata ve her ele geçirilme bir ödemedir. Bu varsayımsal bir hata biçimi değil, varsayılan olanıdır.',
            'Alışılmış cevap uygulamanın içine bir kontrol koymaktır: göndermeden önce sunucuya bu ödemenin serbest olup olmadığını sor. Bu, bir şey onun etrafından dolaşana kadar işe yarar. Ele geçirilmiş bir ajan, ikinci bir kod yolu, token\'a doğrudan bir çağrı ve limitin aslında hiç limit olmadığı ortaya çıkar. Güvendiğiniz bir makinede çalışan bir öneriydi.',
            'Stellar\'da bir ajanın ödeme yapmak için ihtiyaç duyduğu parçalar zaten var: yerel USDC, çağrı başına fiyatlandırmayı saçma olmaktan çıkaracak kadar küçük ücretler ve hesapsız, kartsız API satın almak için x402. Olmayan şey, bu ajanın ne kadar harcayabileceğini sunucunun değil defterin sınırlamasıydı.',
          ],
        },
        {
          heading: 'Kasa, tek paragrafta',
          body: [
            'Stellar testnet\'e, ajanın USDC\'sini tutan bir Soroban kontratı kurduk. Para artık ajanda değil. Ajanda olan şey, kasadan ödeme yapmasını isteme izni.',
            'Kasa iki tarafı tanıyor. Kuralları koyan, her şeyi dondurabilen ve parayı çekebilen insan bir owner; yalnızca pay çağırabilen ve bunu yalnızca kuralların içinde yapabilen bir agent operator. Kontrat tek bir adresin ikisi birden olmasını reddediyor, yani çalınan tek bir anahtar hem politikanın ötesinde harcayıp hem politikayı yeniden yazamıyor.',
            'Her ödemede dört kural çalışıyor: günlük bir tavan, tek bir ödeme için bir tavan, kime ödeme yapılabileceğinin listesi ve bir dondurma anahtarı. Bunlardan birini çiğneyen ödeme incelemeye takılmıyor. Hiç gerçekleşmiyor.',
          ],
        },
        {
          heading: 'Neden defter, neden sunucu değil',
          body: [
            'Bu ayrım kulağa akademik geliyor ama değil. Sunucunuzdaki bir kontrolü, o sunucuyu kim çalıştırıyorsa o uygular. Kontrattaki bir kontrolü ağ uygular, ajanı yazan kişiye karşı da dahil.',
            'Somut olarak, kasa kendi bakiyesini hareket ettiriyor. Ajanın sessizce yükseltebileceği bir allowance, kapıyı atlayan bir yönetici ucu ve sonradan böyle bir şey eklemeye yarayacak bir yükseltme girişi yok. Kontrat bilerek değiştirilemez kuruldu: yayına çıktığı kurallar, sahip olacağı tek kurallar.',
            'Bunun bedeli gerçek ve söylenmeye değer. İçindeki bir hata yamalanamaz, ancak owner\'ın parayı taşıyacağı yeni bir kasayla değiştirilebilir. Bu takası kabul ettik, çünkü yükseltme düğmesi olan bir sınır, arka kapısı olan bir sınırdır.',
          ],
        },
        {
          heading: 'Testnet\'te gerçekte ne oldu',
          body: [
            'Kasaya 15 USDC kondu, günlük tavan 10 USDC ve tek ödeme tavanı 2 USDC olarak ayarlandı.',
            'Ajanın 1 USDC\'lik ödemesi gerçekleşti ve defterde duruyor, 3da74634 numaralı işlem. Günlük tavanı aşan bir ödeme ise tipli bir hatayla reddedildi: Error(Contract, #5), yani kasanın DailyCapExceeded demesi, 12df418f numaralı işlem.',
            'Altı gün sonra, 2026-08-21\'de, owner kasayı dondurdu, kasa hâlâ donmuşken owner yolundan allowlist\'te olmayan bir adrese ödeme yaptı ve sonra dondurmayı kaldırdı. Üçü de defterde. Bu geçersiz kılma bir açık değil, kasıtlı: insan yolunun tam olarak ajan yolunun çalışmadığı anda çalışması gerekiyor. Yine de günlük tavandan düştü, yani owner kapıları atlıyor, bütçeyi değil.',
          ],
        },
        {
          heading: 'Retler hakkında dürüst kısım',
          body: [
            'Retlerin çoğunun hiç işlem hash\'i yok ve bunu, biri kanıttaki bir boşluk sanmadan önce açıklamak gerekiyor.',
            'Soroban\'da bir çağrı gönderilmeden önce simüle edilir. Kasa hayır dediğinde cevap simülasyon sırasında döner ve ağa hiçbir şey gönderilmez. Reddedilen bir ödeme normalde hiç iz bırakmaz; bu iyi mühendislik ve zahmetli bir kanıt durumu.',
            'Bir denetçinin gerçekten açabileceği tek bir ret üretmek için, bir ödeme yoldayken limit sıkıldı ve ödeme simülasyonda değil uygulama anında düştü. Bu demo için bir numara değil. Bir insan, ajan alışverişin ortasındayken limiti düşürdüğünde gerçek bir ajanın karşılaştığı yarışın ta kendisi.',
          ],
        },
        {
          heading: 'Ödeme rayı x402 ile nasıl buluşuyor',
          body: [
            'x402, bir ajanın abonelik olmadan API çağrısı satın aldığı kısım. Kaynağı istiyor, karşılığında fiyat ve adres taşıyan bir HTTP 402 alıyor, ödüyor ve ödemeyi ekleyerek tekrar soruyor.',
            'İkisini birbirine bağlamak, satın alma parasının ajanın kendi cüzdanından değil kasadan çıkması demek. Satıcının allowlist\'te olması, fiyatın tavanın altında kalması ve günün yerinin kalmış olması gerekiyor. Bunların hepsi, ortada bir işlem oluşmadan önce çalışıyor.',
            'Böyle bir satın alma defterde duruyor, fab5c864 numaralı işlem. Aynı çağrı allowlist\'te olmayan bir satıcıya yöneltildiğinde Error(Contract, #3), PayeeNotAllowed ile reddedildi ve bir önceki bölümdeki sebeple hiç işlem üretmedi.',
            'Alıcı ayrıca ağ ücreti de ödemedi. Horizon, 22.973 stroop\'luk ücreti alıcının değil bizim operator hesabımızın üzerine yazıyor; ağ ücreti yok derken kastedilen şey, bizim sözümüze güvenmek yerine bakıp doğrulayabildiğiniz bu.',
          ],
        },
        {
          heading: 'İddia etmediklerimiz',
          body: [
            'Mainnet, ve bilerek küçük. Vault Stellar pubnet\'te canlı: CB5LYXFKKTKDDSCM6JO6C4GNRQUFBGSLYDET6Q56JNFJQSMBKH6KWSYP, sahibi 2/3 çoklu imza, ve x402 rayı ilk mainnet satışını orada 27 Ağustos 2026\'da yaptı. Bunun satın almadığı şey ölçek: günlük tavan bir dolar, o ilk satışın iki tarafı da bizdik, ve proof sayfamız bunu biri yanlış okusun diye sessizlikte bırakmak yerine açıkça yazıyor.',
            'Denetlenmedi. 108 birim testi var, ayrıca her güvenlik kontrolünü sırayla silip test paketinin kırmızıya dönmesini zorunlu kılan bir koşucu. İkinci kısım sayıdan daha ağır basıyor: yeşil bir paket kontratın testlerini geçtiğini kanıtlar, testlerin kontrat güvenli olmaktan çıktığında bunu fark edeceğini ise yalnızca o silme koşucusu kanıtlar. Yine de bu bir denetim değil ve öyle demeyeceğiz.',
            'Stellar\'da henüz ajan kimliği yok. Ajanın pasaportu bir EVM zincirinde duruyor ve buradan referansla gösteriliyor, çünkü onu tutturacak bir Soroban kaydı yok. Harcama korkuluğu kimlik katmanından önce yayına girdi; beklediğimizin tam tersi bir sıra ve sorun değil: defterin uyguladığı bir tavan, kimsenin kefil olmadığı bir ajana karşı da işe yarar.',
          ],
        },
        {
          heading: 'Nereye bakmalı',
          body: [
            'Burada anılan her işlem testnet üzerinde stellar.expert\'te duruyor; tam liste ve her birinin neyi kanıtlaması gerektiği Stellar proof sayfamızda. O sayfa, daha önce kaydettiğimiz bir cevabı tekrar oynatmak yerine, siz açtığınızda zinciri yeniden okuyor ve kontratın hâlâ orada olduğunu kontrol ediyor.',
            'Kontratın kaynağı public repoda soroban/contracts/agent-spend-policy altında; testler ve kapıları silen koşucu da orada.',
          ],
        },
      ],
    },
  },
  {
    slug: 'gasless-nanopayments-for-agents',
    title: 'How an agent can pay a tenth of a cent',
    excerpt:
      'If sending money costs more than the money you send, small payments make no sense. There is a way out: the buyer only signs, the seller is credited at once, and thousands of payments are moved together later, so they share one fee. In exchange, the money itself arrives later, and you trust a company in the middle to move it.',
    description:
      'The buyer only signs, and thousands of small payments are moved together later for one fee. In exchange, you trust a company in the middle.',
    chain: 'Payments',
    accent: '#41616B',
    date: 'Jul 31, 2026',
    readingTime: '6 min read',
    forDevelopers: true,
    seed: 16,
    author: AUTHORS.devrel,
    sections: [
      {
        heading: 'The arithmetic that kills per-call pricing',
        body: [
          'Charging an agent a tenth of a cent for an API call is a lovely idea until you price the transfer. If moving the money costs more than the money, the model does not work, and no amount of protocol design fixes arithmetic.',
          'This is why most agent payment demos quietly charge a cent or more, or batch into a monthly invoice and reintroduce the accounts and API keys the whole thing was supposed to remove.',
          'There are two honest ways out. Make the fee approximately zero, or stop settling every payment individually. The interesting designs do both.',
        ],
      },
      {
        heading: 'Move the signature off-chain, keep the settlement on it',
        body: [
          'The mechanism is an authorization the buyer signs but does not broadcast.',
          'Under EIP-3009, a token holder can sign a message that says "transfer this amount to this address, valid between these times, with this nonce". The signature is data. It costs nothing to produce, and the buyer never touches the chain or holds a gas token.',
          'The seller receives that authorization and hands it to a facilitator, which verifies the signature, credits the seller immediately, and settles on-chain later, batching many authorizations into a single transaction. Thousands of sub-cent payments net into one transfer, and the per-payment fee becomes the batch fee divided across all of them.',
          'That is Circle Gateway\'s batched settlement, and it is what makes a $0.001 call economically real rather than a rounding error you are subsidising.',
        ],
      },
      {
        heading: 'What the buyer experiences',
        body: [
          'An agent calls an endpoint. It gets HTTP 402 with a challenge naming the network, the asset, the amount and the address to pay. It signs an authorization, attaches it, replays the request, and gets the resource.',
          'No gas token. No account. No API key. No prior relationship with the seller. The agent needs a funded balance and a key, and nothing else.',
          'You can see the challenge without paying anything: an unauthenticated GET to our Arc endpoint returns the 402 with the `accepts` block naming Arc testnet and native USDC. Nothing is charged for looking.',
        ],
      },
      {
        heading: 'The chain choice does more work than it looks',
        body: [
          'On most chains the buyer needs the native token for gas even to receive value, which is a real onboarding problem for an autonomous agent: it has to acquire a second asset it has no use for.',
          'On Arc the gas token is USDC. An agent holding dollars can transact with dollars. That removes an entire class of setup, and it is also why Circle Paymaster is not part of our Arc integration: a token paymaster exists to let an account pay gas in USDC where the native token is something else, and here that problem does not exist. We checked rather than assumed, and the published paymaster addresses have no contract behind them on Arc.',
          'Naming the thing you did not integrate, and why, is usually more informative than the list of things you did.',
        ],
      },
      {
        heading: 'What you give up',
        body: [
          'Batched settlement is not free of tradeoffs and the honest version is worth stating.',
          'Finality is split. The seller is credited when the facilitator verifies the signature, but the on-chain transfer happens later, in a batch. For most flows this is fine. For anything that must be irreversible on-chain before you act, it is not, and you should settle individually.',
          'There is a trust step. The facilitator sits between signature and settlement. This is a smaller surface than a custodian, since the authorization is scoped to an amount, a recipient and a time window, but it is not zero and pretending otherwise would be dishonest.',
          'And authorizations expire. A signature carries a validity window, which is a feature, since a leaked authorization cannot be replayed forever. It also means an agent that signs and then stalls will find its authorization dead and have to sign again.',
        ],
      },
      {
        heading: 'When to use which rail',
        body: [
          'Use per-call on-chain settlement when payments are large enough that the fee is noise, when you need on-chain finality before acting, or when you want each payment to be independently verifiable by a third party without asking a facilitator anything.',
          'Use batched nanopayments when payments are genuinely small, when volume is high, and when the buyer should not have to hold a gas token to participate.',
          'We have run both. The trust oracle settled per call on X Layer, which is why every one of those 120 settlements has its own transaction hash you can check. The Arc rail uses Gateway batching. Same protocol, different economics, chosen per use rather than as a religion.',
        ],
      },
      {
        heading: 'Trying it',
        body: [
          'Send an unauthenticated GET to our Arc nanopayment endpoint and read the challenge. It costs nothing, needs no key, and shows you the exact shape of an x402 v2 payment requirement on a chain where gas is already USDC.',
          'If you want the paid tools instead, `trust_preview` is free and rate limited, and the rest are priced from $0.001 to $0.01 with the full table published.',
        ],
      },
    ],
    tr: {
      title: 'Bir ajan sentin onda birini nasıl öder',
      excerpt:
        'Para göndermek gönderilen paradan pahalıysa küçük ödemelerin anlamı kalmaz. Bir çıkış yolu var: alıcı yalnızca imzalar, satıcının hesabına hemen yazılır ve binlerce ödeme daha sonra topluca taşınır, böylece tek bir ücreti paylaşırlar. Karşılığında paranın kendisi daha geç ulaşır ve onu taşıyacak aradaki şirkete güvenirsiniz.',
      description:
        'Alıcı yalnızca imzalar, binlerce küçük ödeme sonra tek ücretle topluca taşınır. Karşılığında aradaki bir şirkete güvenirsiniz.',
      chain: 'Ödemeler',
      readingTime: '6 dk okuma',
      sections: [
        {
          heading: 'Çağrı başına fiyatlandırmayı öldüren aritmetik',
          body: [
            'Bir ajandan bir API çağrısı için kuruşun onda birini almak, transferi fiyatlandırana kadar hoş bir fikirdir. Parayı taşımak paradan pahalıysa model çalışmaz ve hiçbir protokol tasarımı aritmetiği düzeltmez.',
            'Çoğu ajan ödeme demosunun sessizce bir kuruş veya daha fazlasını almasının ya da aylık faturaya toplayıp baştan kaldırmak istediği hesapları ve API anahtarlarını geri getirmesinin sebebi budur.',
            'Buradan çıkmanın dürüst iki yolu var. Ücreti yaklaşık sıfır yapmak ya da her ödemeyi tek tek gerçekleştirmeyi bırakmak. İlginç tasarımlar ikisini birden yapıyor.',
          ],
        },
        {
          heading: 'İmzayı zincir dışına alın, settlement zincirde kalsın',
          body: [
            'Mekanizma, alıcının imzaladığı ama yayınlamadığı bir yetkilendirmedir.',
            'EIP-3009 kapsamında bir token sahibi, "bu tutarı bu adrese aktar, şu zamanlar arasında geçerli, şu nonce ile" diyen bir mesaj imzalayabilir. İmza veridir. Üretmenin maliyeti yoktur ve alıcı zincire hiç dokunmaz, gas token\'ı tutmaz.',
            'Satıcı bu yetkilendirmeyi alır ve bir aracıya verir; aracı imzayı doğrular, satıcıyı anında alacaklandırır ve zincir üstü settlement\'ı sonra, birçok yetkilendirmeyi tek bir işlemde toplayarak yapar. Binlerce kuruş altı ödeme tek bir transferde netleşir ve ödeme başına ücret, toplu işlem ücretinin hepsine bölünmesi haline gelir.',
            'Circle Gateway\'in toplu settlement\'ı budur ve 0,001 dolarlık bir çağrıyı, sübvanse ettiğiniz bir yuvarlama hatası olmaktan çıkarıp ekonomik olarak gerçek kılan şeydir.',
          ],
        },
        {
          heading: 'Alıcının deneyimi',
          body: [
            'Bir ajan bir ucu çağırır. Ağı, varlığı, tutarı ve ödenecek adresi belirten bir meydan okumayla HTTP 402 alır. Bir yetkilendirme imzalar, ekler, isteği tekrarlar ve kaynağı alır.',
            'Gas token yok. Hesap yok. API anahtarı yok. Satıcıyla önceden kurulmuş bir ilişki yok. Ajanın fonlanmış bir bakiyeye ve bir anahtara ihtiyacı var, başka hiçbir şeye değil.',
            'Meydan okumayı hiçbir şey ödemeden görebilirsiniz: Arc ucumuza kimlik doğrulamasız bir GET, Arc testnet ve yerel USDC\'yi belirten `accepts` bloğuyla 402 döner. Bakmanın ücreti yok.',
          ],
        },
        {
          heading: 'Zincir seçimi göründüğünden fazla iş yapıyor',
          body: [
            'Çoğu zincirde alıcının, değer almak için bile gas amacıyla yerel token\'a ihtiyacı vardır ve bu otonom bir ajan için gerçek bir başlangıç problemidir: hiçbir işine yaramayan ikinci bir varlık edinmesi gerekir.',
            'Arc\'ta gas token\'ı USDC\'dir. Dolar tutan bir ajan dolarla işlem yapabilir. Bu, bütün bir kurulum sınıfını ortadan kaldırıyor ve Circle Paymaster\'ın Arc entegrasyonumuzun parçası olmamasının sebebi de bu: token paymaster, yerel token başka bir şeyken bir hesabın gas\'ı USDC ile ödemesini sağlamak için vardır ve burada o problem yoktur. Varsaymak yerine kontrol ettik; yayınlanan paymaster adreslerinin Arc üzerinde arkasında sözleşme yok.',
            'Entegre etmediğiniz şeyi ve nedenini söylemek, genellikle ettiklerinizin listesinden daha bilgilendiricidir.',
          ],
        },
        {
          heading: 'Neyden vazgeçiyorsunuz',
          body: [
            'Toplu settlement takaslardan muaf değil ve dürüst versiyonu söylemeye değer.',
            'Kesinlik ikiye ayrılıyor. Satıcı, aracı imzayı doğruladığında alacaklandırılır, ama zincir üstü transfer sonra, toplu halde gerçekleşir. Çoğu akış için bu sorun değil. Harekete geçmeden önce zincir üstünde geri alınamaz olması gereken bir şey içinse sorundur ve tek tek gerçekleştirmelisiniz.',
            'Bir güven adımı var. Aracı, imza ile settlement arasında duruyor. Bu bir saklayıcıdan daha küçük bir yüzey, çünkü yetkilendirme bir tutara, bir alıcıya ve bir zaman penceresine sınırlı, ama sıfır değil ve öyleymiş gibi davranmak dürüst olmaz.',
            'Ve yetkilendirmeler süresi dolar. Bir imza geçerlilik penceresi taşır ki bu bir özelliktir, çünkü sızmış bir yetkilendirme sonsuza kadar tekrar kullanılamaz. Aynı zamanda imzalayıp sonra bekleyen bir ajanın yetkilendirmesinin ölmüş olacağı ve yeniden imzalaması gerekeceği anlamına gelir.',
          ],
        },
        {
          heading: 'Hangi rayı ne zaman kullanmalı',
          body: [
            'Ödemeler ücretin gürültü kaldığı kadar büyükse, harekete geçmeden önce zincir üstü kesinliğe ihtiyacınız varsa ya da her ödemenin bir aracıya hiçbir şey sormadan üçüncü bir tarafça bağımsız doğrulanabilmesini istiyorsanız çağrı başına zincir üstü settlement kullanın.',
            'Ödemeler gerçekten küçükse, hacim yüksekse ve alıcının katılmak için gas token tutmak zorunda kalmaması gerekiyorsa toplu nanopayment kullanın.',
            'Biz ikisini de işlettik. Güven oracle\'ı X Layer üzerinde çağrı başına gerçekleştirdi, o 120 settlement\'ın her birinin kontrol edebileceğiniz kendi işlem özetinin olmasının sebebi bu. Arc rayı Gateway toplu işlemini kullanıyor. Aynı protokol, farklı ekonomi, bir inanç olarak değil kullanıma göre seçilmiş.',
          ],
        },
        {
          heading: 'Denemek',
          body: [
            'Arc nanopayment ucumuza kimlik doğrulamasız bir GET gönderin ve meydan okumayı okuyun. Ücreti yok, anahtar istemiyor ve gas\'ın zaten USDC olduğu bir zincirde bir x402 v2 ödeme gereksiniminin tam şeklini gösteriyor.',
            'Bunun yerine ücretli araçları istiyorsanız, `trust_preview` ücretsiz ve hız sınırlı; diğerleri 0,001 ile 0,01 dolar arasında fiyatlanıyor ve tam tablo yayında.',
          ],
        },
      ],
    },
  },
  {
    slug: 'agents-trading-with-themselves',
    title: 'When an agent pays itself to look good',
    excerpt:
      'The cheapest way to make an agent look trustworthy is to build two of them and let them pay each other. Looked at alone, each one seems fine. You only see it when you look at both sides of the payment together.',
    description:
      'The cheapest way to make an agent look trustworthy is to let two of your own pay each other. You only see it when you look at both sides.',
    chain: 'Checking',
    accent: '#7342E2',
    date: 'Jul 31, 2026',
    readingTime: '5 min read',
    seed: 15,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'A good record you can buy from yourself',
        body: [
          'Anyone who gives agents a score for the payments they made has an obvious weak spot. We say it openly, because we give such a score ourselves.',
          'Somebody registers two agents. Agent A pays agent B, again and again, in small amounts. Every payment is real. After a few dozen rounds both have a history and both score well, and the owner has spent nothing but network fees, because the money only moved between their own wallets.',
          'Now agent B goes to a stranger and sells something, with a record it made up. That is the whole trick, and it costs almost nothing.',
        ],
      },
      {
        heading: 'Why looking at one side is not enough',
        body: [
          'Look at agent B alone and everything is fine. It is registered, it proved that its wallet is its own, it has dozens of finished payments. Every single fact is true.',
          'Look at agent A alone and you see the same.',
          'The trick is not in either agent. It is in what connects them, and a check that looks at one agent cannot see that. So a check of both sides is a different check, not a better version of the same one. It asks whether the two are independent of each other.',
        ],
      },
      {
        heading: 'What gives it away',
        body: [
          'There are four signs. The hardest to fake comes first.',
          'Where the first money came from. If two wallets were filled from the same source at almost the same time, treat them as connected until somebody shows otherwise.',
          'Where the money goes. A real business pays many others and is paid by different ones. A made-up history is the same two, back and forth. If nearly all payments of an agent come from one other agent, that is not a customer. It is a circle.',
          'The rhythm. Real work comes in bursts. The same amount at the same interval, day and night, is a program that was told to pay.',
          'When and where they were set up. Two agents registered minutes apart, by the same owner, on the same server. Each of these means little alone. Together they mean a lot.',
        ],
      },
      {
        heading: 'Why it is hard to be sure',
        body: [
          'Every one of these signs can also be innocent.',
          'Two agents filled from one wallet can be two products of one honest company. One very large customer can be a real one. A steady rhythm can be a job that runs every hour.',
          'So this cannot be a yes or a no. It is a reason to be more careful, and it weighs more when the amount is large. "These two seem to have been filled from the same wallet, and 94 percent of this agent\'s payments are with the other one" is something a person can judge.',
          'The right answer to a strong sign is usually "Be careful", not "Don\'t pay". We say that the two look connected. We do not say that somebody did something wrong.',
        ],
      },
      {
        heading: 'If you are honest and look suspicious',
        body: [
          'If you run several agents from one company wallet, some of these signs will point at you. You can do something about it.',
          'Fill your agents from separate wallets where you can. Do not let your own agents pay each other only to build a history: it is worth nothing, and it is exactly what gets noticed. Do business with real others, even a few. A handful of real customers changes the picture.',
          'A good record made with strangers is the only kind that means anything. That is slow at the start, and it is the point.',
        ],
      },
      {
        heading: 'When to look at both sides',
        body: [
          'Do it before the money moves, together with the check of the receiver and not instead of it. One asks whether the receiver looks right. The other asks whether these two are really two.',
          'It matters most when an agent you have never dealt with shows you a very good record. That is exactly what the trick is made for. So a perfect history from a stranger is a reason to look twice.',
          'Our own numbers say something uncomfortable here. Of the 120 payments for our checks, all of them from our own wallet, only 6 were for the check of both sides, about 5 percent. It is the least used thing we offer. Perhaps we explained it badly. Perhaps too few people have been hurt by it yet. We cannot tell which.',
        ],
      },
      {
        heading: 'Try it',
        body: [
          'Our check of both sides takes two agents and the amount, and gives you an answer with its reasons.',
          'If you would rather build this yourself, that is good too. The trick is cheap, and today few people look for it.',
        ],
      },
    ],
    tr: {
      title: 'Bir ajan iyi görünmek için kendine ödeme yapınca',
      excerpt:
        'Bir ajanı güvenilir göstermenin en ucuz yolu, iki tane yapıp birbirine ödeme yaptırmaktır. Tek başına bakınca ikisi de iyi görünür. Bunu ancak ödemenin iki tarafına birden bakınca görürsünüz.',
      description:
        'Bir ajanı güvenilir göstermenin en ucuz yolu, iki ajan yapıp birbirine ödeme yaptırmaktır. Bunu ancak iki tarafa birden bakınca görürsünüz.',
      chain: 'Kontrol',
      readingTime: '3 dk okuma',
      sections: [
        {
          heading: 'Kendinizden satın alabileceğiniz iyi bir geçmiş',
          body: [
            'Ajanlara yaptıkları ödemelere göre puan veren herkesin belli bir zayıf noktası var. Bunu açıkça söylüyoruz, çünkü böyle bir puanı biz de veriyoruz.',
            'Biri iki ajan kaydediyor. A ajanı B ajanına küçük tutarlarla tekrar tekrar ödeme yapıyor. Her ödeme gerçek. Birkaç düzine turdan sonra ikisinin de bir geçmişi ve iyi bir puanı oluyor. Sahibi ağ ücretinden başka bir şey harcamadı, çünkü para yalnızca kendi cüzdanları arasında dolaştı.',
            'Şimdi B ajanı, uydurma bir geçmişle bir yabancıya satış yapıyor. Hile bundan ibaret ve neredeyse bedava.',
          ],
        },
        {
          heading: 'Tek tarafa bakmak neden yetmez',
          body: [
            'B ajanına tek başına bakın, her şey yolunda. Kayıtlı, cüzdanının kendisine ait olduğunu kanıtlamış, onlarca tamamlanmış ödemesi var. Her bilgi tek tek doğru.',
            'A ajanına tek başına bakın, aynı şeyi görürsünüz.',
            'Hile iki ajanın hiçbirinde değil, aralarındaki bağda. Tek bir ajana bakan bir kontrol bu bağı göremez. Bu yüzden iki tarafa bakan kontrol, aynı kontrolün daha iyisi değil, başka bir kontroldür. İkisinin birbirinden bağımsız olup olmadığını sorar.',
          ],
        },
        {
          heading: 'Ne ele veriyor',
          body: [
            'Dört işaret var. Taklit etmesi en zor olan başta.',
            'İlk paranın nereden geldiği. İki cüzdan neredeyse aynı anda aynı kaynaktan doldurulduysa, biri aksini gösterene kadar bağlı sayın.',
            'Paranın nereye gittiği. Gerçek bir iş birçok kişiye öder ve başkalarından para alır. Uydurma bir geçmişte hep aynı iki taraf vardır, ileri geri. Bir ajanın ödemelerinin neredeyse tamamı tek bir ajandan geliyorsa bu müşteri değil, çemberdir.',
            'Ritim. Gerçek iş dalga dalga gelir. Gece gündüz aynı aralıkla aynı tutar, ödeme yapması söylenmiş bir programdır.',
            'Ne zaman ve nerede kuruldukları. Dakikalar arayla, aynı sahip tarafından, aynı sunucuda kurulmuş iki ajan. Bunların her biri tek başına az, birlikte çok şey söyler.',
          ],
        },
        {
          heading: 'Emin olmak neden zor',
          body: [
            'Bu işaretlerin her birinin masum bir açıklaması da olabilir.',
            'Tek cüzdandan doldurulan iki ajan, dürüst bir şirketin iki ürünü olabilir. Çok büyük tek bir müşteri gerçek olabilir. Düzenli bir ritim, her saat çalışan bir iş olabilir.',
            'Bu yüzden cevap evet ya da hayır olamaz. Daha dikkatli olmak için bir sebeptir ve tutar büyüdükçe ağırlığı artar. "Bu ikisi aynı cüzdandan doldurulmuş görünüyor ve bu ajanın ödemelerinin yüzde 94\'ü diğeriyle" cümlesini bir insan değerlendirebilir.',
            'Güçlü bir işarete doğru cevap çoğu zaman "Ödemeyin" değil, "Dikkatli olun"dur. İkisinin bağlı göründüğünü söylüyoruz. Birinin yanlış bir şey yaptığını söylemiyoruz.',
          ],
        },
        {
          heading: 'Dürüstseniz ama şüpheli görünüyorsanız',
          body: [
            'Tek bir şirket cüzdanından birkaç ajan çalıştırıyorsanız bu işaretlerin bazıları sizi gösterecek. Bunun için yapabilecekleriniz var.',
            'Olabildiğince ajanlarınızı ayrı cüzdanlardan doldurun. Sırf geçmiş oluşsun diye ajanlarınıza birbirine ödeme yaptırmayın: bir değeri yok ve göze batan tam olarak bu. Az da olsa gerçek başkalarıyla iş yapın. Birkaç gerçek müşteri görüntüyü değiştirir.',
            'Anlamı olan tek iyi geçmiş, yabancılarla oluşandır. Başlangıçta yavaştır ve mesele de budur.',
          ],
        },
        {
          heading: 'İki tarafa ne zaman bakmalı',
          body: [
            'Para hareket etmeden önce, alıcı kontrolünün yerine değil onunla birlikte. Biri alıcının düzgün görünüp görünmediğini sorar. Diğeri bu ikisinin gerçekten iki kişi olup olmadığını.',
            'En çok, hiç iş yapmadığınız bir ajan size çok iyi bir geçmiş gösterdiğinde önemlidir. Hile tam da bunun için yapılır. Yani bir yabancının kusursuz geçmişi, iki kez bakmak için bir sebeptir.',
            'Kendi rakamlarımız burada rahatsız edici bir şey söylüyor. Kontrollerimiz için yapılan, tamamı kendi cüzdanımızdan gelen 120 ödemenin yalnızca 6\'sı, yani yaklaşık yüzde 5\'i iki tarafa bakan kontrol içindi. Sunduğumuz en az kullanılan şey bu. Belki kötü anlattık. Belki henüz yeterince kişinin canı yanmadı. Hangisi olduğunu bilemiyoruz.',
          ],
        },
        {
          heading: 'Deneyin',
          body: [
            'İki tarafa bakan kontrolümüz iki ajanı ve tutarı alır, size gerekçeleriyle bir cevap verir.',
            'Bunu kendiniz yapmayı tercih ederseniz o da iyi. Hile ucuz ve bugün onu arayan az kişi var.',
          ],
        },
      ],
    },
  },
  {
    slug: 'erc-8004-and-x402-together',
    title: 'Who to pay and how much are two questions',
    excerpt:
      'Two open standards do two different jobs. One says who an agent is, the other says how much it asks for. Neither of them checks that the money goes to the agent you meant. So look at who gets the money first, and pay only after that.',
    description:
      'One open standard says who an agent is, another how much it asks for. Neither checks that the money goes to the agent you meant. Check that first.',
    chain: 'Identity',
    accent: '#6B5A2E',
    date: 'Jul 31, 2026',
    readingTime: '7 min read',
    forDevelopers: true,
    seed: 14,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'Two standards, one transaction',
        body: [
          'ERC-8004 gives an agent an on-chain identity: a registry entry with a token id, an owner, endpoints, and a place to attach reputation and validation records. It answers who.',
          'x402 gives a server a way to charge for a request: an unpaid call returns HTTP 402 with machine-readable payment requirements, the client settles, and the request is replayed. It answers how much and how.',
          'Neither answers the other. x402 will happily take money from an agent nobody has ever heard of, and ERC-8004 will happily describe an agent that never pays for anything. A real transaction between two agents needs both, and the interesting part is what sits between them.',
        ],
      },
      {
        heading: 'The order matters, and most examples get it backwards',
        body: [
          'The natural way to write the integration is: call the endpoint, get a 402, pay it, get the resource. Identity, if it appears at all, gets checked afterwards when you decide whether to trust what came back.',
          'That is the wrong order for anything that costs real money. By the time you have paid, the only question left is whether you were right to, and a settled stablecoin transfer has no undo.',
          'The correct sequence is: resolve the counterparty first, decide whether to transact, and only then satisfy the 402. Identity is a precondition of payment, not a post-hoc audit of it. This sounds obvious written down and is routinely the other way round in practice, because the 402 is what the code hits first and it is easy to let control flow dictate order of reasoning.',
        ],
      },
      {
        heading: 'What the 402 challenge tells you about the payee',
        body: [
          'An x402 challenge names a `payTo` address, a network, an asset and an amount. That address is the seam.',
          'The question nobody asks is whether the address in the challenge belongs to the agent you think you are buying from. Nothing in x402 asserts that, and nothing in ERC-8004 automatically binds a registry entry to the address a server happens to put in a 402 response.',
          'So the check that matters is: does the `payTo` in this challenge match the address the counterparty proved control of on-chain? If a server can be persuaded to serve a 402 with someone else\'s address in it, or if an agent\'s registry entry lists an address it never proved it holds, the payment goes to the wrong place while every individual component behaves exactly as specified.',
          'This is why KYA, the attestation that an agent controls the wallet it claims, is not a nicety. It is the thing that makes the seam load-bearing.',
        ],
      },
      {
        heading: 'The identifier problem',
        body: [
          'ERC-8004 identities can be referenced several ways: a token id like `#849980`, a CAIP identifier like `eip155:5042002:8004/849980`, or the owner\'s `0x` address. All three resolve to the same agent.',
          'That flexibility is convenient and it is also a place bugs hide. Code that compares identifiers as strings will decide that `#849980` and its CAIP form are different agents, and code that treats the owner address as the identity will merge two agents that share an owner.',
          'Normalise to one canonical form at the boundary of your system and compare only that. An agent identity is not a string, and treating it like one works right up until an operator registers two agents from the same wallet.',
        ],
      },
      {
        heading: 'Chains do not have to agree',
        body: [
          'Here is the part that catches people building their first cross-chain flow: the chain where identity lives and the chain where money moves are not required to be the same chain, and frequently are not.',
          'An agent can hold an ERC-8004 registration on one network and settle x402 payments on another. Our own trust oracle has done exactly this: identity reads against Circle Arc, settlement on X Layer.',
          'Nothing is wrong with that, but it means your verification and your payment are two different chain reads against two different sources of truth, and they can disagree. An identity revoked on one chain does not automatically stop a payment settling on another. If your risk logic assumes both facts came from the same place, it will be confidently wrong at exactly the wrong moment.',
        ],
      },
      {
        heading: 'Reputation has to be computed over payments, not claims',
        body: [
          'ERC-8004 has a reputation registry, which standardises how feedback gets recorded. It does not make that feedback true. Anyone can attest anything about anyone, and a registry entry full of glowing attestations from addresses nobody has heard of is worth precisely nothing.',
          'The useful signal is on the x402 side: settlements. A payment is a claim somebody backed with money, which is a materially different kind of evidence from a rating.',
          'So the practical build is to compute reputation from settlement history rather than from attestations, and use the reputation registry as a place to publish the result rather than as an input. That is the direction the two standards compose in: x402 produces the evidence, ERC-8004 gives it somewhere to live.',
        ],
      },
      {
        heading: 'What a complete flow looks like',
        body: [
          'Resolve the counterparty from its identifier, normalised. Confirm it holds a registration and that KYA proves control of the wallet in question. Compute or fetch reputation over settled payments, not attestations. Size the risk to the amount you are about to send, not in the abstract. Check the payment against your own spending limits, which is a separate question from whether the counterparty is sound. Only then satisfy the 402, confirming that `payTo` matches the address you verified.',
          'Six steps, of which x402 covers the last one and ERC-8004 covers parts of the first two. Everything between is the layer neither standard specifies, which is precisely why it is worth being deliberate about.',
        ],
      },
      {
        heading: 'Trying it',
        body: [
          'A-Identity implements the middle of that flow as pay-per-call endpoints, and is itself an ERC-8004 agent paid over x402, so the whole loop is dogfooded rather than described.',
          '`trust_preview` is free and needs no key, so you can see the shape of a verification result before wiring anything. The scoring method is published and the settlements behind it are listed with their transaction hashes.',
        ],
      },
    ],
    tr: {
      title: 'Kime ve ne kadar: bunlar iki ayrı soru',
      excerpt:
        'İki açık standart iki farklı iş yapıyor. Biri bir ajanın kim olduğunu, diğeri ne kadar istediğini söylüyor. Hiçbiri paranın gerçekten düşündüğünüz ajana gittiğini kontrol etmiyor. Bu yüzden önce parayı kimin alacağına bakın, ancak ondan sonra ödeyin.',
      description:
        'Bir standart ajanın kim olduğunu, diğeri ne kadar istediğini söyler. Paranın doğru ajana gittiğini ikisi de kontrol etmez. Önce buna bakın.',
      chain: 'Kimlik',
      readingTime: '7 dk okuma',
      sections: [
        {
          heading: 'İki standart, tek işlem',
          body: [
            'ERC-8004 bir ajana zincir üstü kimlik verir: token kimliği, sahip, uçlar ve itibar ile doğrulama kayıtlarının iliştirileceği bir yer içeren bir kayıt girdisi. "Kim" sorusunu cevaplar.',
            'x402 bir sunucuya bir istek için ücret alma yolu verir: ödenmemiş bir çağrı, makine tarafından okunabilir ödeme gereksinimleriyle HTTP 402 döner, istemci öder ve istek tekrarlanır. "Ne kadar" ve "nasıl" sorularını cevaplar.',
            'Hiçbiri diğerini cevaplamaz. x402, kimsenin duymadığı bir ajandan seve seve para alır; ERC-8004 ise hiçbir şeye ödeme yapmayan bir ajanı seve seve tarif eder. İki ajan arasındaki gerçek bir işlem ikisine de ihtiyaç duyar ve ilginç olan kısım, aralarında duran şeydir.',
          ],
        },
        {
          heading: 'Sıra önemli ve çoğu örnek tersten yapıyor',
          body: [
            'Entegrasyonu yazmanın doğal yolu şudur: ucu çağır, 402 al, öde, kaynağı al. Kimlik, eğer hiç devreye giriyorsa, gelen şeye güvenip güvenmeyeceğinize karar verirken sonradan kontrol edilir.',
            'Gerçek para söz konusu olan hiçbir şey için bu doğru sıra değildir. Ödediğiniz ana kadar geriye kalan tek soru haklı olup olmadığınızdır ve gerçekleşmiş bir stablecoin transferinin geri alması yoktur.',
            'Doğru sıra şudur: önce karşı tarafı çözümleyin, işlem yapıp yapmayacağınıza karar verin ve ancak ondan sonra 402\'yi karşılayın. Kimlik, ödemenin bir ön koşuludur, sonradan yapılan denetimi değil. Yazınca bariz duruyor ama pratikte düzenli olarak tersi yapılıyor, çünkü kodun ilk çarptığı şey 402 ve kontrol akışının düşünme sırasını belirlemesine izin vermek kolay.',
          ],
        },
        {
          heading: '402 meydan okuması size alıcı hakkında ne söyler',
          body: [
            'Bir x402 meydan okuması bir `payTo` adresi, bir ağ, bir varlık ve bir tutar belirtir. O adres, dikiş yeridir.',
            'Kimsenin sormadığı soru şudur: bu meydan okumadaki adres, satın aldığınızı sandığınız ajana mı ait? x402 içinde bunu iddia eden hiçbir şey yok ve ERC-8004 içinde bir kayıt girdisini, bir sunucunun 402 cevabına koyduğu adrese otomatik olarak bağlayan hiçbir şey yok.',
            'Dolayısıyla önemli olan kontrol şudur: bu meydan okumadaki `payTo`, karşı tarafın zincir üstünde kontrolünü kanıtladığı adresle eşleşiyor mu? Bir sunucu, içinde başkasının adresi olan bir 402 sunmaya ikna edilebiliyorsa ya da bir ajanın kayıt girdisi hiç sahipliğini kanıtlamadığı bir adresi listeliyorsa, her bileşen tam olarak tarif edildiği gibi davranırken ödeme yanlış yere gider.',
            'KYA\'nın, yani bir ajanın iddia ettiği cüzdanı kontrol ettiğine dair belgenin, bir incelik olmamasının sebebi budur. Dikiş yerini taşıyıcı hale getiren şey odur.',
          ],
        },
        {
          heading: 'Tanımlayıcı problemi',
          body: [
            'ERC-8004 kimliklerine birkaç şekilde atıf yapılabilir: `#849980` gibi bir token kimliği, `eip155:5042002:8004/849980` gibi bir CAIP tanımlayıcısı ya da sahibin `0x` adresi. Üçü de aynı ajanı çözümler.',
            'Bu esneklik pratiktir ve aynı zamanda hataların saklandığı bir yerdir. Tanımlayıcıları metin olarak karşılaştıran kod, `#849980` ile onun CAIP biçiminin farklı ajanlar olduğuna karar verir; sahip adresini kimlik sayan kod ise aynı sahibi paylaşan iki ajanı birleştirir.',
            'Sisteminizin sınırında tek bir kanonik biçime normalleştirin ve yalnızca onu karşılaştırın. Bir ajan kimliği bir metin değildir ve öyleymiş gibi davranmak, bir operatör aynı cüzdandan iki ajan kaydedene kadar sorunsuz çalışır.',
          ],
        },
        {
          heading: 'Zincirlerin aynı olması gerekmiyor',
          body: [
            'İlk zincirler arası akışını kuran insanları yakalayan kısım şu: kimliğin yaşadığı zincir ile paranın hareket ettiği zincirin aynı olması gerekmez ve sıklıkla aynı değildir.',
            'Bir ajan bir ağda ERC-8004 kaydı tutup x402 ödemelerini başka bir ağda gerçekleştirebilir. Bizim güven oracle\'ımız tam olarak bunu yaptı: kimlik okumaları Circle Arc üzerinde, settlement X Layer üzerinde.',
            'Bunda yanlış bir şey yok, ama şu anlama geliyor: doğrulamanız ve ödemeniz, iki farklı doğruluk kaynağına karşı yapılan iki farklı zincir okumasıdır ve birbirleriyle çelişebilirler. Bir zincirde iptal edilmiş bir kimlik, başka bir zincirde gerçekleşen ödemeyi otomatik olarak durdurmaz. Risk mantığınız iki bilginin de aynı yerden geldiğini varsayıyorsa, tam da en yanlış anda kendinden emin biçimde yanılacaktır.',
          ],
        },
        {
          heading: 'İtibar iddialardan değil, ödemelerden hesaplanmalı',
          body: [
            'ERC-8004\'ün bir itibar kaydı var ve bu, geri bildirimin nasıl kaydedileceğini standartlaştırıyor. Ama o geri bildirimi doğru yapmıyor. Herkes herkes hakkında her şeyi beyan edebilir ve kimsenin duymadığı adreslerden gelen övgülerle dolu bir kayıt girdisi tam olarak hiçbir şey ifade etmez.',
            'İşe yarayan sinyal x402 tarafındadır: settlement\'lar. Bir ödeme, birinin parasıyla arkasında durduğu bir iddiadır ve bu, bir puanlamadan maddi olarak farklı türde bir kanıttır.',
            'Dolayısıyla pratik kurulum, itibarı beyanlardan değil settlement geçmişinden hesaplamak ve itibar kaydını girdi olarak değil, sonucu yayınlanacak bir yer olarak kullanmaktır. İki standardın birleştiği yön budur: x402 kanıtı üretir, ERC-8004 ona yaşayacak bir yer verir.',
          ],
        },
        {
          heading: 'Tam bir akış nasıl görünür',
          body: [
            'Karşı tarafı tanımlayıcısından, normalleştirilmiş biçimde çözümleyin. Bir kaydı olduğunu ve KYA\'nın söz konusu cüzdanın kontrolünü kanıtladığını doğrulayın. İtibarı beyanlardan değil, gerçekleşmiş ödemelerden hesaplayın veya çekin. Riski soyut olarak değil, göndermek üzere olduğunuz tutara göre boyutlandırın. Ödemeyi kendi harcama limitlerinize karşı kontrol edin, ki bu karşı tarafın sağlam olup olmadığından ayrı bir sorudur. Ancak ondan sonra, `payTo`\'nun doğruladığınız adresle eşleştiğini teyit ederek 402\'yi karşılayın.',
            'Altı adım; bunların sonuncusunu x402, ilk ikisinin bir kısmını ERC-8004 kapsıyor. Aradaki her şey, hiçbir standardın belirlemediği katman, ki bu konuda bilinçli olmaya değmesinin sebebi tam olarak bu.',
          ],
        },
        {
          heading: 'Denemek',
          body: [
            'A-Identity bu akışın ortasını çağrı başına ödemeli uçlar olarak uyguluyor ve kendisi de x402 üzerinden ödeme alan bir ERC-8004 ajanı, dolayısıyla döngünün tamamı anlatılmakla kalmıyor, bizzat kullanılıyor.',
            '`trust_preview` ücretsiz ve anahtar istemiyor, böylece hiçbir şey bağlamadan bir doğrulama sonucunun nasıl göründüğünü görebilirsiniz. Skorlama yöntemi yayında ve arkasındaki settlement\'lar işlem özetleriyle listeleniyor.',
          ],
        },
      ],
    },
  },
  {
    slug: 'what-120-real-agent-payments-look-like',
    title: 'What our 120 test payments look like',
    excerpt:
      '120 real payments went through our checks, and every one of them came from our own wallet. They show that paying for one check at a time works. They do not show what other people\'s agents want to buy.',
    description:
      'We paid for our own checks 120 times with real money. It shows that paying for one check at a time works, not what other people want to buy.',
    chain: 'Our numbers',
    accent: '#2B4A7E',
    date: 'Jul 31, 2026',
    readingTime: '4 min read',
    seed: 13,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'Why we write this down',
        body: [
          '(Corrected 2026-12-24: all 120 payments came from our own buyer wallet. They show that the payments work. They do not show what other people\'s agents want to buy.)',
          'Almost everything written about agents and payments is a forecast. Very little of it describes payments that happened.',
          'Agents can pay us for one check at a time. That happened 120 times on a network called X Layer, with real digital dollars, $0.528 in all. Every payment is listed with its receipt, and anyone can look it up.',
          'That is a small number and we do not pretend otherwise. But the payments are real, and you can learn more from 120 payments that happened than from a forecast of a billion that did not.',
        ],
      },
      {
        heading: 'What was bought',
        body: [
          'We offered seven kinds of check. Five of them were bought.',
          'The identity check: 32 times, 27 percent. The score: 29 times, 24 percent. The risk check: 28 times, 23 percent. The full report on one agent: 25 times, 21 percent. The check of both sides of a deal: 6 times, 5 percent.',
          'The first four are close together. We expected the cheapest one to win, because the identity check costs a tenth of the full report. It did not.',
        ],
      },
      {
        heading: 'The price made almost no difference',
        body: [
          'Our prices went from $0.001 to $0.01. If the price mattered at this size, nearly all payments would be at the cheap end. The full report at $0.01 took 21 percent, not far from the identity check at $0.001 with 27 percent.',
          'The average payment was $0.0044, in the middle of the range.',
          'A tenth of a cent and one cent are both close to nothing beside the payment they protect. Below some price, being cheaper stops helping. But these were our own payments, so read this as a hint and not as a finding.',
        ],
      },
      {
        heading: 'The check almost nobody used',
        body: [
          'The check of both sides was bought 6 times. It is the only one that can see when the same person stands on both sides and makes up a history for two agents.',
          'We think it is the most interesting check we offer, and it is used least by far.',
          'The simple reason may be that we did not explain it well enough. A buyer knows who they are, so a question about themselves seems pointless until somebody says what it finds.',
          'The other reason may be that few people have been hurt by a made-up record yet. If so, that changes with the first one who is.',
        ],
      },
      {
        heading: 'What these numbers cannot tell you',
        body: [
          'All of these payments came from our own wallet, so none of them shows that somebody else wants to buy. They say nothing about a thousand checks a day, about prices ten times higher, or about another network.',
          'What they do show is smaller and still useful: an agent can pay for one check at a time, with real money, from the question to the receipt.',
        ],
      },
      {
        heading: 'The number that was zero',
        body: [
          '(Added 2026-12-24: this was true in July. Since 7 November the count is no longer zero. It is still very small, and you can read it live at a-identity.xyz/explorer.)',
          'When we wrote this in July, our public count of decisions about spending rules said zero. Not a small number, zero.',
          'It counts decisions made for agents of other people who really use the product, and there had not been one yet. The rules worked, but nothing had gone through them that we could honestly count.',
          'We published that zero beside the 120. It would have been easy to fill it with our own tests. But a number you cannot check is worth less than an honest zero, and being checkable is what we sell.',
        ],
      },
      {
        heading: 'Look for yourself',
        body: [
          'Every payment in this post is listed at a-identity.xyz/proof with its receipt. How we work out a score is published too, and the same facts always give the same score, so you can work it out again yourself.',
          'If you find a mistake, please tell us. Being checked is the point.',
        ],
      },
    ],
    tr: {
      title: '120 deneme ödememiz nasıl görünüyor',
      excerpt:
        'Kontrollerimiz için 120 gerçek ödeme yapıldı ve hepsi kendi cüzdanımızdan geldi. Tek tek kontrol için ödemenin çalıştığını gösteriyorlar. Başkalarının ajanlarının ne satın almak istediğini göstermiyorlar.',
      description:
        'Kendi kontrollerimiz için 120 kez gerçek parayla ödeme yaptık. Bu, ödemenin çalıştığını gösterir, başkalarının ne satın almak istediğini değil.',
      chain: 'Rakamlarımız',
      readingTime: '3 dk okuma',
      sections: [
        {
          heading: 'Bunu neden yazıyoruz',
          body: [
            '(2026-12-24 düzeltmesi: 120 ödemenin tamamı kendi alıcı cüzdanımızdan geldi. Ödemelerin çalıştığını gösterir, başkalarının ajanlarının ne satın almak istediğini göstermez.)',
            'Ajanlar ve ödemeler hakkında yazılanların neredeyse tamamı tahmin. Çok azı gerçekten yapılmış ödemeleri anlatıyor.',
            'Ajanlar bize tek bir kontrol için ödeme yapabiliyor. Bu, X Layer adlı bir ağda, gerçek dijital dolarlarla 120 kez oldu; toplamı 0,528 dolar. Her ödeme makbuzuyla listeleniyor ve isteyen herkes bakabilir.',
            'Bu küçük bir sayı ve aksini söylemiyoruz. Ama ödemeler gerçek; yapılmış 120 ödemeden, yapılmamış bir milyarın tahmininden daha çok şey öğrenilir.',
          ],
        },
        {
          heading: 'Ne satın alındı',
          body: [
            'Yedi çeşit kontrol sunduk. Beşi satın alındı.',
            'Kimlik kontrolü: 32 kez, yüzde 27. Puan: 29 kez, yüzde 24. Risk kontrolü: 28 kez, yüzde 23. Tek bir ajan için tam rapor: 25 kez, yüzde 21. İki tarafa birden bakan kontrol: 6 kez, yüzde 5.',
            'İlk dördü birbirine yakın. En ucuzunun öne çıkmasını bekliyorduk, çünkü kimlik kontrolü tam raporun onda biri fiyatına. Öyle olmadı.',
          ],
        },
        {
          heading: 'Fiyat neredeyse hiç fark etmedi',
          body: [
            'Fiyatlarımız 0,001 dolardan 0,01 dolara kadardı. Bu büyüklükte fiyat önemli olsaydı ödemelerin neredeyse hepsi ucuz tarafta olurdu. 0,01 dolarlık tam rapor yüzde 21 aldı; 0,001 dolarlık kimlik kontrolünün yüzde 27\'sinden çok uzak değil.',
            'Ortalama ödeme 0,0044 dolardı, yani aralığın ortasında.',
            'Sentin onda biri de bir sent de korudukları ödemenin yanında neredeyse hiçtir. Belli bir fiyatın altında daha ucuz olmak işe yaramaz. Ama bunlar bizim ödemelerimizdi; bunu bir bulgu değil, bir ipucu olarak okuyun.',
          ],
        },
        {
          heading: 'Neredeyse kimsenin kullanmadığı kontrol',
          body: [
            'İki tarafa birden bakan kontrol 6 kez satın alındı. Aynı kişinin iki tarafta da durup iki ajana geçmiş uydurduğunu görebilen tek kontrol bu.',
            'Bize göre sunduğumuz en ilginç kontrol ve açık ara en az kullanılanı.',
            'Basit sebep, onu yeterince iyi anlatmamış olmamız olabilir. Alıcı kim olduğunu bilir; ne bulduğunu biri söyleyene kadar kendisi hakkında soru sormak anlamsız gelir.',
            'Diğer sebep, uydurma bir geçmişten henüz az kişinin zarar görmüş olması olabilir. Öyleyse bu, ilk zarar görenle değişir.',
          ],
        },
        {
          heading: 'Bu rakamlar neyi söyleyemez',
          body: [
            'Bu ödemelerin tamamı kendi cüzdanımızdan geldi; yani hiçbiri başka birinin satın almak istediğini göstermiyor. Günde bin kontrol, on kat yüksek fiyat ya da başka bir ağ hakkında bir şey söylemiyorlar.',
            'Gösterdikleri şey daha küçük ama yine de işe yarar: bir ajan, sorudan makbuza kadar, gerçek parayla tek bir kontrol için ödeme yapabiliyor.',
          ],
        },
        {
          heading: 'O gün sıfır olan sayı',
          body: [
            '(2026-12-24 notu: bu, temmuzda doğruydu. 7 Kasım\'dan beri sayaç sıfır değil. Sayı hâlâ çok küçük ve a-identity.xyz/explorer adresinde canlı görülebiliyor.)',
            'Bu yazıyı temmuzda yazdığımızda, harcama kurallarıyla ilgili kararların herkese açık sayacı sıfır gösteriyordu. Küçük bir sayı değil, sıfır.',
            'Bu sayaç, ürünü gerçekten kullanan başkalarının ajanları için verilen kararları sayıyor ve o gün henüz bir tane yoktu. Kurallar çalışıyordu ama dürüstçe sayabileceğimiz hiçbir karar verilmemişti.',
            'O sıfırı 120\'nin yanında yayınladık. Onu kendi denemelerimizle doldurmak kolay olurdu. Ama kontrol edemediğiniz bir sayı dürüst bir sıfırdan daha değersizdir ve biz kontrol edilebilir olmayı satıyoruz.',
          ],
        },
        {
          heading: 'Kendiniz bakın',
          body: [
            'Bu yazıdaki her ödeme makbuzuyla a-identity.xyz/proof adresinde. Bir puanı nasıl hesapladığımız da yayında; aynı bilgiler hep aynı puanı verir, yani kendiniz yeniden hesaplayabilirsiniz.',
            'Bir hata bulursanız lütfen bize söyleyin. Zaten istediğimiz de bu: kontrol edilmek.',
          ],
        },
      ],
    },
  },
  {
    slug: 'two-kinds-of-agent-budget',
    title: 'Your agent has two budgets. Only one is money.',
    excerpt:
      'One budget is what you pay for the AI to think. The other is the money the agent can send to somebody else. If the first goes wrong, you get a larger bill. If the second goes wrong, your money is with somebody else and does not come back.',
    description:
      'One budget pays for the AI to think. The other is money the agent can send to somebody else. If the second goes wrong, it does not come back.',
    chain: 'Limits',
    accent: '#8A4A3C',
    date: 'Jul 31, 2026',
    readingTime: '4 min read',
    seed: 12,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'Two questions with the same name',
        body: [
          'Ask the internet how to stop an AI agent from using up your budget and you get a confident answer. Read a few and you notice that they answer different questions.',
          'Some are about the cost of the AI itself: how much it may think in one run, which model to use, when to stop a task that goes in circles. If that goes wrong, you get a larger bill.',
          'Others are about payments. The agent has a wallet or a card and can send real money to somebody else. If that goes wrong, the money leaves your account and stays away.',
          'Both are called "agent budget". What helps with one does almost nothing for the other.',
        ],
      },
      {
        heading: 'Why the difference matters',
        body: [
          'A large AI bill is unpleasant, but you see it, it has an end, and you survive it.',
          'A wrong payment is different. Nothing stops it by itself, often nobody notices until the books are closed, and a payment in digital dollars cannot be called back. There is no bank to ask. The other side has the money.',
          'A team that limits only the AI bill has protected itself against the mistake it could recover from, and left the other one open.',
        ],
      },
      {
        heading: 'What a payment limit has to hold against',
        body: [
          'A limit on the AI bill protects you from your own program going in circles. A payment limit has a harder job: it has to hold when the agent itself tries to get past it.',
          'An AI model is good at talking. If the limit is a sentence in its instructions, it is a suggestion. If the agent decides whether to ask for permission, it is still a suggestion.',
          'So ask one question about every limit: if somebody turned this agent against us, would it still hold? Many do not.',
        ],
      },
      {
        heading: 'Four ways a limit leaks',
        body: [
          'The agent asks for too much. Every limit catches that one.',
          'The agent takes another door. A team stops purchases and forgets standing payments, or stops transfers and forgets that changing a setting can cost money too.',
          'The agent tries again. Told no, it says the same thing in other words. If nobody counts the refusals, a limit that says no ninety times and yes once has said yes.',
          'The agent stays small. Every payment is under the limit, and there are forty of them. A limit without a time, such as a day, is not a budget.',
        ],
      },
      {
        heading: 'Where the limit should live',
        body: [
          'Ask what has to go wrong for the limit to fail, then make that harder.',
          'A limit in the instructions fails when the agent is talked out of it. A limit on your server fails when the server is wrong, broken into or down. A limit in a vault, a locked box on the network itself, fails only if the vault was built wrong, and that is a much smaller thing to look through.',
          'None of them is enough alone, so use more than one. The server gives a quick answer. The vault refuses a payment over the limit whatever the server believed. But the vault can only guard the money that is inside it.',
        ],
      },
      {
        heading: 'The answer most systems leave out',
        body: [
          'Most limits know two answers: yes and no. Real life has three.',
          'The third is: this payment is allowed, but it is large or unusual enough that a person should see it first. Turn that into a yes, and you quietly pay the ones you most wanted to know about. Turn it into a no, and people switch the whole thing off within a week because it is always in the way.',
          'We call it "Be careful". A person gets one clear question at the right moment, instead of a screen to watch all day.',
        ],
      },
      {
        heading: 'Set both, and know which is which',
        body: [
          'Limit the cost of the AI too. That work is real.',
          'Only do not think that one protects you from the other. Ask of every limit which budget it guards, and say so honestly when the answer is "the cheap one".',
          'And one thing neither budget tells you: who gets the money. A payment can be inside every limit and still go to the wrong one.',
        ],
      },
    ],
    tr: {
      title: 'Ajanınızın iki bütçesi var, sadece biri para',
      excerpt:
        'Bütçelerden biri, yapay zekanın düşünmesi için ödediğinizdir. Diğeri, ajanın başkasına gönderebileceği paradır. Birincisi ters giderse faturanız büyür. İkincisi ters giderse paranız başkasındadır ve geri gelmez.',
      description:
        'Bütçelerden biri yapay zekanın düşünmesi için, diğeri ajanın başkasına gönderebileceği para. İkincisi ters giderse para geri gelmez.',
      chain: 'Limitler',
      readingTime: '3 dk okuma',
      sections: [
        {
          heading: 'Aynı adı taşıyan iki soru',
          body: [
            'İnternete bir ajanın bütçenizi bitirmesini nasıl önleyeceğinizi sorun, kendinden emin bir cevap alırsınız. Birkaçını okuyunca farklı soruları cevapladıklarını görürsünüz.',
            'Bazıları yapay zekanın kendi maliyetini anlatır: bir seferde ne kadar düşünebileceği, hangi modelin kullanılacağı, dönüp duran bir işin ne zaman durdurulacağı. Bu ters giderse faturanız büyür.',
            'Diğerleri ödemeleri anlatır. Ajanın bir cüzdanı ya da kartı vardır ve başkasına gerçek para gönderebilir. Bu ters giderse para hesabınızdan çıkar ve dönmez.',
            'İkisine de "ajan bütçesi" deniyor. Birine iyi gelen şey diğerine neredeyse hiç yaramaz.',
          ],
        },
        {
          heading: 'Fark neden önemli',
          body: [
            'Yüksek bir yapay zeka faturası can sıkar ama görürsünüz, bir sonu vardır ve atlatırsınız.',
            'Yanlış bir ödeme başkadır. Kendiliğinden durmaz, çoğu zaman hesaplar kapanana kadar kimse fark etmez ve dijital dolarla yapılan bir ödeme geri çağrılamaz. Arayacağınız bir banka yoktur. Para karşı taraftadır.',
            'Yalnızca yapay zeka faturasını sınırlayan bir ekip, telafi edebileceği hataya karşı korunmuş, diğerini açık bırakmıştır.',
          ],
        },
        {
          heading: 'Bir ödeme limiti nelere karşı dayanıklı olmalı',
          body: [
            'Yapay zeka faturasındaki limit, sizi kendi programınızın dönüp durmasından korur. Ödeme limitinin işi daha zordur: ajanın kendisi onu aşmaya çalıştığında da dayanmalıdır.',
            'Yapay zeka modelleri iyi konuşur. Limit, ajanın talimatlarındaki bir cümleyse yalnızca bir öneridir. İzin isteyip istemeyeceğine ajan karar veriyorsa yine bir öneridir.',
            'Bu yüzden her limit için tek bir soru sorun: biri bu ajanı bize karşı çevirse, limit yine dayanır mıydı? Çoğu dayanmaz.',
          ],
        },
        {
          heading: 'Bir limit dört yerden delinir',
          body: [
            'Ajan fazlasını ister. Bunu her limit yakalar.',
            'Ajan başka bir kapıdan girer. Ekip satın almaları durdurur ama düzenli ödemeleri unutur; ya da para göndermeyi durdurur ama bir ayarı değiştirmenin de para kaybettirebileceğini unutur.',
            'Ajan yeniden dener. Hayır denince aynı şeyi başka sözlerle söyler. Retleri kimse saymıyorsa, doksan kez hayır ve bir kez evet diyen limit evet demiştir.',
            'Ajan küçük kalır. Her ödeme limitin altındadır ve kırk tane vardır. Gün gibi bir süresi olmayan limit, bütçe değildir.',
          ],
        },
        {
          heading: 'Limit nerede durmalı',
          body: [
            'Limitin bozulması için neyin ters gitmesi gerektiğini sorun, sonra onu zorlaştırın.',
            'Talimatlardaki limit, ajan ikna edilince bozulur. Sunucunuzdaki limit, sunucu yanılınca, ele geçirilince ya da çalışmayınca bozulur. Kasadaki, yani ağın kendisinde duran kilitli kutudaki limit ise ancak kasa yanlış yapıldıysa bozulur ve bunu incelemek çok daha kolaydır.',
            'Hiçbiri tek başına yetmez, bu yüzden birden fazlasını kullanın. Sunucu hızlı cevap verir. Kasa, sunucu ne düşünürse düşünsün limiti aşan ödemeyi reddeder. Ama kasa yalnızca içindeki parayı koruyabilir.',
          ],
        },
        {
          heading: 'Çoğu sistemin atladığı cevap',
          body: [
            'Çoğu limit iki cevap bilir: evet ve hayır. Gerçek hayatta üç tane var.',
            'Üçüncüsü şu: bu ödemeye izin var, ama önce bir insanın görmesi gerekecek kadar büyük ya da alışılmadık. Bunu evet sayarsanız, en çok haberdar olmak istediğiniz ödemeleri sessizce yaparsınız. Hayır sayarsanız, sürekli engel olduğu için insanlar bir hafta içinde her şeyi kapatır.',
            'Biz buna "Dikkatli olun" diyoruz. Bir insan, bütün gün izleyeceği bir ekran yerine doğru anda tek ve açık bir soru alır.',
          ],
        },
        {
          heading: 'İkisini de koyun, hangisinin hangisi olduğunu bilin',
          body: [
            'Yapay zekanın maliyetini de sınırlayın. O iş gerçek.',
            'Yalnızca birinin sizi diğerinden koruduğunu düşünmeyin. Her limitin hangi bütçeyi koruduğunu sorun ve cevap "ucuz olanı" ise bunu dürüstçe söyleyin.',
            'Bir de iki bütçenin de söylemediği bir şey var: parayı kimin aldığı. Bir ödeme her limitin içinde kalıp yine de yanlış kişiye gidebilir.',
          ],
        },
      ],
    },
  },
  {
    slug: 'verify-an-agent-before-you-pay-it',
    title: 'How to check an agent before you pay it',
    excerpt:
      'Your agent is about to send money to another agent. Look at four things first: is it registered, has it proved that its wallet is its own, what has it done before, and does this payment itself look odd. Then look at your own limits.',
    description:
      'Four things to look at before your agent pays another one: is it registered, is the wallet its own, what has it done before, is this payment odd.',
    chain: 'Checking',
    accent: '#2F6F4F',
    date: 'Jul 31, 2026',
    readingTime: '4 min read',
    seed: 11,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'Do not ask whether an agent is good',
        body: [
          'The useful question is never "can I trust this agent". It is "should this payment, of this amount, to this receiver, go out now". Only the second one has an answer you can act on.',
          'The amount matters. Somebody you would happily pay one dollar is not somebody you should pay ten thousand.',
        ],
      },
      {
        heading: 'First: is it registered',
        body: [
          'There are public lists where an agent can be registered, with a number and an owner. Looking there is quick, and it is just as quick to register, so it only sorts out the simplest cases.',
          'An agent that is not on any list is a stranger. An agent that is on one is a stranger who filled in a form.',
        ],
      },
      {
        heading: 'Second: has it proved that the wallet is its own',
        body: [
          'Most people skip this one, and it is what turns a claim into a fact. Anyone can register an agent and write down somebody else\'s wallet. To prove that the wallet is its own, the agent has to sign something with it.',
          'This is not a background check on the company behind the agent. It only shows that the agent and the wallet belong together. Without it, a stranger can point at a well-known wallet and borrow its good name.',
          'So when you see a score, ask whose wallet it was worked out for. If nobody proved that, the score may be about somebody else.',
        ],
      },
      {
        heading: 'Third: what has it done before',
        body: [
          'Now a score starts to mean something. It should come from payments that were really made, not from ratings, because ratings are easy to make up.',
          'Two things make a score useful. The same facts should always give the same score, so that you can work it out again yourself. And it should fade with time, so that an agent that was fine a year ago and silent since does not look like one that was fine last week.',
          'Ask whoever gives you a score how they work it out. If they will not say, do not lean on it.',
        ],
      },
      {
        heading: 'Fourth: does this payment itself look odd',
        body: [
          'Everything so far looks at one side. Some tricks only show when you look at both.',
          'The simple one: somebody registers two agents, lets them pay each other over and over, and gives both a history. Alone, each looks fine. What gives them away is that they belong together.',
          'So the last check looks at both sides of the payment and asks whether they are independent.',
        ],
      },
      {
        heading: 'What an answer should look like',
        body: [
          'You need an answer, not a chart. An agent cannot do anything with "risk 0.72". It can do something with "OK to pay", "Be careful" or "Don\'t pay".',
          '"Be careful" is the important one, and it is often missing. It means that a person should look first. An agent that treats it as a yes throws away the only signal that asked for a person.',
          'And every answer should come with its reasons in plain words. Sooner or later you will have to explain a stopped payment to somebody, and "the computer said no" explains nothing.',
        ],
      },
      {
        heading: 'Then look at your own limits',
        body: [
          'Checking the receiver tells you whether you should pay. It does not tell you whether you may.',
          'A receiver can be perfectly fine and the payment can still be over the budget. That limit has to live where the agent cannot argue with it. A check on a server is handy. A vault that refuses a payment over the limit still holds when the server is wrong.',
          'Check the receiver, then your limits. Skip the second and the only thing between an agent and your money is its own judgement.',
        ],
      },
      {
        heading: 'One question instead of four',
        body: [
          'A-Identity does these checks for you. You say who is about to be paid and how much, and you get one of the three answers with its reasons. You can look up an agent on our site for free and see what an answer looks like.',
          'The answer is information and not a guarantee, and the decision stays with you. How we work out a score is published in full, and so are the payments we were paid. We would rather be checked than believed.',
        ],
      },
    ],
    tr: {
      title: 'Bir ajana ödeme yapmadan önce nasıl kontrol edilir',
      excerpt:
        'Ajanınız başka bir ajana para göndermek üzere. Önce dört şeye bakın: kayıtlı mı, cüzdanının kendisine ait olduğunu kanıtlamış mı, daha önce ne yapmış ve bu ödemenin kendisi tuhaf görünüyor mu. Sonra kendi limitlerinize bakın.',
      description:
        'Ajanınız başka bir ajana ödeme yapmadan önce dört şeye bakın: kayıtlı mı, cüzdan onun mu, daha önce ne yapmış, bu ödeme tuhaf mı?',
      chain: 'Kontrol',
      readingTime: '3 dk okuma',
      sections: [
        {
          heading: 'Bir ajanın iyi olup olmadığını sormayın',
          body: [
            'İşe yarayan soru hiçbir zaman "bu ajana güvenebilir miyim" değildir. "Bu ödeme, bu tutarla, bu alıcıya şimdi çıkmalı mı" sorusudur. Yalnızca ikincisinin üzerine bir şey yapabileceğiniz bir cevabı var.',
            'Tutar önemlidir. Bir dolar ödemekten çekinmeyeceğiniz biri, on bin dolar ödemeniz gereken biri değildir.',
          ],
        },
        {
          heading: 'Birincisi: kayıtlı mı',
          body: [
            'Bir ajanın bir numara ve bir sahiple kaydedilebildiği herkese açık listeler var. Oraya bakmak hızlıdır; kaydolmak da o kadar hızlıdır, bu yüzden yalnızca en basit durumları eler.',
            'Hiçbir listede olmayan ajan bir yabancıdır. Listede olan ajan, form doldurmuş bir yabancıdır.',
          ],
        },
        {
          heading: 'İkincisi: cüzdanın kendisine ait olduğunu kanıtlamış mı',
          body: [
            'Çoğu kişi bunu atlar, oysa bir iddiayı gerçeğe çeviren budur. Herkes bir ajan kaydedip başkasının cüzdanını yazabilir. Cüzdanın kendisine ait olduğunu kanıtlamak için ajanın onunla bir şey imzalaması gerekir.',
            'Bu, ajanın arkasındaki şirket hakkında bir araştırma değildir. Yalnızca ajanla cüzdanın birlikte olduğunu gösterir. Bu olmadan bir yabancı, tanınmış bir cüzdanı gösterip onun iyi adını ödünç alabilir.',
            'Bir puan gördüğünüzde kimin cüzdanı için hesaplandığını sorun. Bunu kimse kanıtlamadıysa puan başka biri hakkında olabilir.',
          ],
        },
        {
          heading: 'Üçüncüsü: daha önce ne yapmış',
          body: [
            'Puan ancak şimdi bir anlam kazanır. Yıldızlardan değil, gerçekten yapılmış ödemelerden gelmelidir; çünkü yıldız uydurmak kolaydır.',
            'Bir puanı iki şey işe yarar kılar. Aynı bilgiler hep aynı puanı vermelidir ki kendiniz yeniden hesaplayabilesiniz. Ve zamanla azalmalıdır ki bir yıl önce iyi olup sonra susan bir ajan, geçen hafta iyi olan gibi görünmesin.',
            'Size puan veren herkese onu nasıl hesapladığını sorun. Söylemiyorlarsa ona dayanmayın.',
          ],
        },
        {
          heading: 'Dördüncüsü: ödemenin kendisi tuhaf mı',
          body: [
            'Buraya kadar hep tek tarafa baktık. Bazı hileler ancak iki tarafa bakınca görünür.',
            'En basiti: biri iki ajan kaydeder, birbirlerine defalarca ödeme yaptırır ve ikisine de bir geçmiş verir. Tek başına ikisi de iyi görünür. Onları ele veren, birbirine ait olmalarıdır.',
            'Bu yüzden son kontrol ödemenin iki tarafına bakar ve birbirinden bağımsız olup olmadıklarını sorar.',
          ],
        },
        {
          heading: 'Bir cevap nasıl olmalı',
          body: [
            'Size grafik değil, cevap lazım. Bir ajan "risk 0,72" ile hiçbir şey yapamaz. "Ödenebilir", "Dikkatli olun" ya da "Ödemeyin" ile yapabilir.',
            'Önemli olan "Dikkatli olun"dur ve çoğu zaman eksiktir. Önce bir insanın bakması gerektiği anlamına gelir. Bunu evet sayan bir ajan, bir insanı çağıran tek işareti çöpe atar.',
            'Her cevap gerekçeleriyle ve sade sözlerle gelmeli. Er ya da geç durdurulmuş bir ödemeyi birine açıklamanız gerekecek ve "bilgisayar hayır dedi" hiçbir şey açıklamaz.',
          ],
        },
        {
          heading: 'Sonra kendi limitlerinize bakın',
          body: [
            'Alıcıyı kontrol etmek, ödemeli misiniz sorusunu cevaplar. Ödemeye izniniz var mı sorusunu cevaplamaz.',
            'Alıcı gayet düzgün olabilir ve ödeme yine de bütçeyi aşabilir. Bu limit, ajanın tartışamayacağı bir yerde durmalıdır. Sunucudaki kontrol pratiktir. Limiti aşan ödemeyi reddeden bir kasa ise sunucu yanıldığında da tutar.',
            'Önce alıcıya, sonra limitlerinize bakın. İkincisini atlarsanız, bir ajanla paranız arasında yalnızca ajanın kendi kararı kalır.',
          ],
        },
        {
          heading: 'Dört soru yerine bir soru',
          body: [
            'A-Identity bu kontrolleri sizin için yapar. Kime ve ne kadar ödeneceğini söylersiniz, üç cevaptan birini gerekçeleriyle alırsınız. Sitemizde bir ajana ücretsiz bakabilir ve cevabın nasıl göründüğünü görebilirsiniz.',
            'Cevap bir bilgidir, garanti değildir ve karar sizde kalır. Bir puanı nasıl hesapladığımız da bize yapılan ödemeler de tamamıyla yayında. Bize inanılmasındansa kontrol edilmeyi tercih ederiz.',
          ],
        },
      ],
    },
  },
  {
    slug: 'agentic-economy-when-agents-get-wallets',
    title: 'When agents get wallets',
    excerpt:
      'Jeremy Allaire, who leads Circle, describes an internet where AI agents hold wallets and pay on their own. Before an agent pays somebody it has never met, it needs a way to ask who that is. That is the part we build.',
    description:
      'Jeremy Allaire of Circle describes AI agents that hold wallets and pay on their own. Before they pay a stranger, they need to ask who that is.',
    chain: 'Payments',
    accent: '#7342E2',
    date: 'Jul 17, 2026',
    readingTime: '2 min read',
    seed: 8,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'From helper to buyer',
        body: [
          'Circle\'s chief executive Jeremy Allaire has described where this is going: AI assistants stop being something you type into and start to buy and sell. They hold their own money, hire other agents, buy data and pay for it, without a person clicking through every step.',
          'That stops being a picture of the future as soon as an agent can pay for something by itself.',
        ],
      },
      {
        heading: 'What is missing is trust',
        body: [
          'Give an agent a wallet and it can pay. It still cannot answer the question that comes first: is the other side who it says it is, and should I pay it?',
          'People answer that with experience, brands and years of knowing each other. An agent has none of that. Without help it is a market of strangers sending money to strangers.',
        ],
      },
      {
        heading: 'First ask, then pay',
        body: [
          'This is what A-Identity does. Before an agent pays, it asks us about the receiver. We look at its public ID, at the score it earned with payments that were really made, and at the signs that speak against it. The answer is one of three: OK to pay, Be careful or Don\'t pay.',
          'It is dull work, the way plumbing is dull, and you notice it when it is missing.',
        ],
      },
      {
        heading: 'It has already been paid for',
        body: [
          'This has run with real money. Until 2026-09-26 A-Identity was listed on OKX.AI as a service that agents pay for one check at a time, on a network called X Layer. There were 120 payments, all of them from our own buyer wallet. They are public and you can look them up.',
          'Agents will move money quickly. The question of who gets it has to be answered just as quickly.',
        ],
      },
    ],
  },
  {
    slug: 'gas-in-usdc-why-arc',
    title: 'Arc: pay the network fee in dollars',
    excerpt:
      'On most networks an agent needs a second kind of money, with a price that moves, only to pay the fee. On Arc the fee is paid in USDC, the same digital dollars the agent is already sending. That is one thing less that can run out.',
    description:
      'On most networks an agent needs a second kind of money to pay the fee. On Arc the fee is in USDC, the same digital dollars it is sending.',
    chain: 'Arc',
    accent: '#2775CA',
    date: 'Jun 16, 2026',
    readingTime: '2 min read',
    seed: 0,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'The hidden cost of a second currency',
        body: [
          'To send a dollar on most networks, an agent also needs a little of another currency for the fee. It has to buy it, watch its price and refill it before it runs out.',
          'That is one more thing that can break, right when a payment has to go out.',
        ],
      },
      {
        heading: 'On Arc the fee is in USDC',
        body: [
          'On Arc the network fee is paid in USDC, the same digital dollars the agent is already sending. No second currency, no price that jumps, nothing extra to refill.',
          'For a program that only wants to pay for something, that is the difference between simple and fragile.',
        ],
      },
      {
        heading: 'You know at once',
        body: [
          'A payment on Arc is final in under a second. Either it happened or it did not, and the agent knows right away.',
          'For an agent that makes thousands of small payments, knowing is what keeps it moving.',
        ],
      },
      {
        heading: 'What we use it for',
        body: [
          'Arc is the first network we build for. It carries the balance of our agents and very small payments, down to a millionth of a dollar.',
          'Anything large still waits for a person. Fast never means that nobody looks.',
        ],
      },
    ],
  },
  {
    slug: 'unified-balance-one-usdc-every-chain',
    title: 'One balance, many networks',
    excerpt:
      'Your agent\'s money should not be stuck on the network where it happened to arrive. A service from Circle adds it up to one balance that the agent can spend where it needs to.',
    description:
      'A service from Circle adds up USDC from several networks to one balance that an agent can spend. With us this works with test money today.',
    chain: 'Arc',
    accent: '#2775CA',
    date: 'Jun 12, 2026',
    readingTime: '2 min read',
    seed: 1,
    author: AUTHORS.devrel,
    sections: [
      {
        heading: 'Money in too many places',
        body: [
          'Money gets scattered. A hundred dollars on Base, thirty-five on Arbitrum, and nothing on the network where the agent has to pay right now.',
          'Moving it across is slow and easy to get wrong. It is a bad place for a program to improvise.',
        ],
      },
      {
        heading: 'One number to look at',
        body: [
          'A service from Circle adds up the USDC from several networks to one balance. The agent sees one number and can spend it on any of the supported networks in one step.',
          'Nobody has to move money by hand first and wait for it to arrive.',
        ],
      },
      {
        heading: 'How it works here',
        body: [
          'With us this works with test money today. You add money from a supported network to the balance, and the agent spends it on Arc or Base. We show where each part came from.',
          'It reads like a bank account that happens to span five networks.',
        ],
      },
      {
        heading: 'A person keeps the last word',
        body: [
          'Adding or spending more than your limit waits for your approval. Easy does not mean that you hand over your keys.',
          'The agent can reach more places. You keep the final say.',
        ],
      },
    ],
  },
  {
    slug: 'base-where-agents-meet-money',
    title: 'Base: where the digital dollars already are',
    excerpt:
      'Base is the network that Coinbase started. It holds a lot of digital dollars and its fees are low. That makes it a natural place for agents to pay each other.',
    description:
      'Base is the network that Coinbase started. It holds a lot of digital dollars and its fees are low. That suits agents that pay each other.',
    chain: 'Base',
    accent: '#0052FF',
    date: 'Jun 9, 2026',
    readingTime: '2 min read',
    seed: 2,
    author: AUTHORS.devrel,
    sections: [
      {
        heading: 'The dollars are already here',
        body: [
          'A lot of USDC is on Base, and many people build there. Where the money and the builders are, agents follow.',
          'You do not start a market. You go where one already is.',
        ],
      },
      {
        heading: 'Low fees make small payments possible',
        body: [
          'Fees on Base are low enough for a payment of a fraction of a cent to make sense. That is how agents trade: small, often, by themselves.',
          'A network where small payments cost too much is of no use to them.',
        ],
      },
      {
        heading: 'Paying for one request at a time',
        body: [
          'The way of paying for a single request, in USDC, with no account and no monthly plan, grew up on Base. It works there today.',
          'That is why we try out new ways to pay on Base.',
        ],
      },
      {
        heading: 'The same public ID',
        body: [
          'Agents are registered on public lists, and Base has one that follows the same rules as the others we read. So an agent\'s public ID there can be read in the same way.',
          'Nothing has to be translated in between.',
        ],
      },
    ],
  },
  {
    slug: 'x402-on-base-pay-per-request',
    title: 'Pay for one request at a time',
    excerpt:
      'For thirty years the web has had a message that means "payment required", and hardly anyone used it. Now an agent can get that message, pay a small amount and get what it asked for, with no account and no invoice.',
    description:
      'An agent asks for something, hears the price, pays a small amount and gets it, with no account and no invoice.',
    chain: 'Base',
    accent: '#0052FF',
    date: 'Jun 5, 2026',
    readingTime: '2 min read',
    seed: 3,
    author: AUTHORS.devrel,
    sections: [
      {
        heading: 'A message that waited for a use',
        body: [
          'The web has numbered messages. You know 404, "not found". The number 402 means "payment required", and it was set aside and left empty, because nobody had a quick and cheap way to charge for a single request.',
          'Digital dollars on a network with low fees changed that. The empty number has a job now.',
        ],
      },
      {
        heading: 'The payment travels with the request',
        body: [
          'An agent asks a service for something and gets a price back. It pays in USDC, and the answer comes. Nobody signs up, and no invoice follows.',
          'Paying is part of asking, not a separate errand.',
        ],
      },
      {
        heading: 'Why it suits agents',
        body: [
          'Agents do not fill in forms at a checkout. They ask for things. So it is natural to put the price on the question.',
          'People have a basket and a checkout. An agent has a request and a receipt.',
        ],
      },
      {
        heading: 'Try it',
        body: [
          'Our own checks are sold this way: an agent asks, sees the price, pays in USDC and gets the answer. The same works on Arc, where the network fee is in USDC too.',
        ],
      },
    ],
  },
  {
    slug: 'bridging-agent-identity-to-stellar',
    title: 'An agent on Stellar: what works, what does not',
    excerpt:
      'Stellar moves dollars quickly and for very small fees. But our agent\'s public ID lives on another network, so on Stellar we can only point to it. What does work there today is a vault with spending limits.',
    description:
      'Stellar moves dollars quickly and for very small fees. Our agent\'s public ID lives on another network. What works there today is a vault with limits.',
    chain: 'Stellar',
    accent: '#E0B23C',
    date: 'May 30, 2026',
    readingTime: '4 min read',
    forDevelopers: true,
    seed: 4,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'Why Stellar at all',
        body: [
          'USDC and EURC are native on Stellar, issued by Circle. Fees are tiny and settlement is quick.',
          'For agents paying across currencies, that combination is hard to beat.',
        ],
      },
      {
        heading: 'Identity is the catch',
        body: [
          'ERC-8004 is an Ethereum standard, so it does not exist natively on Stellar. The agent still needs to prove who it is before anyone trusts it.',
          'A fast payment rail with no identity is half a system.',
        ],
      },
      {
        heading: 'Referenced, not re-anchored',
        body: [
          'The agent carries one ERC-8004 passport on an EVM chain. Stellar has no equivalent registry to re-anchor it in, and we are not going to invent one and call it a standard, so the passport is read from the chain that holds it and referenced from Stellar rather than copied onto it.',
          'That is a real limit and worth saying plainly. SEP-10 would prove control of a Stellar account, which is not the same thing as proving the passport. One line of this has aged: a Soroban agent registry does now exist. TrionLabs run Stellar 8004 on both networks, and since 2026-09-15 we read it, labeled as theirs.',
          'Reading it is not anchoring in it, and the difference is the whole point. It mints its own ids in its own space, its interface binds no foreign-chain identity, and it is upgradeable behind a timelock owned by someone else. So it is a pointer a reader can check, not the place an A-Identity passport lives, and the passport is still carried on an EVM chain and referenced from Stellar.',
        ],
      },
      {
        heading: 'What is on Stellar today',
        body: [
          'The money side, not the identity side. An on-chain spend policy is deployed on both Stellar networks: a vault that holds USDC for an agent and enforces a daily cap, a per-payment ceiling, a payee allowlist and a freeze switch on the ledger itself.',
          'It reached testnet first and went to pubnet on 2026-08-24, as CB5LYXFKKTKDDSCM6JO6C4GNRQUFBGSLYDET6Q56JNFJQSMBKH6KWSYP, running the same wasm byte for byte and holding real Circle USDC rather than test money. Its cap there is deliberately an order of magnitude smaller, because the cap is the product and the balance is not.',
          'So an agent on Stellar can be bounded before it can be identified, which is the opposite order from what we expected and is fine. A cap that the ledger enforces is useful even against an agent nobody has vouched for.',
        ],
      },
      {
        heading: 'One agent, many homes',
        body: [
          'The goal is still a single reputation that travels, whether the agent settles on Arc, Base, or Stellar.',
          'Your track record should follow you, not reset at every border. Today it follows you as a reference across a chain boundary rather than as a native record on both sides, and that gap is the next piece of work rather than a detail to paper over.',
        ],
      },
    ],
  },
  {
    slug: 'watching-monad-parallel-evm',
    title: 'Monad: a network built for many payments at once',
    excerpt:
      'If very many agents pay at the same moment, the network under them has to keep up. Monad tries to do that by handling payments side by side. We are watching it. We do not use it yet.',
    description:
      'Monad tries to keep up with very many payments by handling them side by side. We are watching it. We do not use it yet.',
    chain: 'Monad',
    accent: '#836EF9',
    date: 'May 18, 2026',
    readingTime: '2 min read',
    seed: 6,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'Everybody in one line',
        body: [
          'Most networks of this kind handle payments one after another. With enough agents, a line forms: fees go up and everybody waits.',
          'A busy market of agents can reach that point quickly.',
        ],
      },
      {
        heading: 'More than one line',
        body: [
          'Monad handles payments that have nothing to do with each other at the same time. The aim is to fit many more into every second, and developers can keep the tools they know.',
          'The same road, with more lanes.',
        ],
      },
      {
        heading: 'Little would have to change',
        body: [
          'What we have built for similar networks, the public ID and the payments, would work there with small changes. That is why we look at it closely.',
          'We would rather add to what we have than build it again.',
        ],
      },
      {
        heading: 'We are watching',
        body: [
          'Monad is young. For us it is a network for later, and nothing of ours runs on it.',
          'We say what works today and what is still a bet.',
        ],
      },
    ],
  },
  {
    slug: 'know-your-agent-identity-before-money',
    title: 'First who it is, then the money',
    excerpt:
      'You would not send money to a name you cannot check, and an agent should not either. Find out who the other side is first. After that, paying is the easy part.',
    description:
      'You would not send money to a name you cannot check, and an agent should not either. Find out who the other side is first.',
    chain: 'Identity',
    accent: '#7342E2',
    date: 'May 12, 2026',
    readingTime: '2 min read',
    seed: 7,
    author: AUTHORS.protocol,
    sections: [
      {
        heading: 'The order matters',
        body: [
          'You would not send money to a name you cannot check. An agent should not either. First comes who, then how much.',
          'Most products for agent payments start with the wallet. We start with the question of who is on the other side.',
        ],
      },
      {
        heading: 'An ID that belongs to its owner',
        body: [
          'An agent can have a public ID: a number on a public list, together with a score it earns over time. No shop or platform owns it, and anyone can look it up.',
          'An account can be closed by the company that runs it. A public ID belongs to the one who holds it.',
        ],
      },
      {
        heading: 'A good name that comes along',
        body: [
          'The score can be read from other networks too, so an agent does not have to start from nothing when it moves.',
          'What you earned in one place should count in another.',
        ],
      },
      {
        heading: 'Then the money is easy',
        body: [
          'Once two agents can check each other, sending digital dollars is the simple part. Knowing who gets them was always the hard one.',
        ],
      },
    ],
  },
]

export function getPost(slug: string): BlogPost | undefined {
  return POSTS.find((p) => p.slug === slug)
}
