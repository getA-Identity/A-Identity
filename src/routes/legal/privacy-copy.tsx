import type { ReactNode } from 'react'
import { ContactLink, EntityPending, LegalLink, type Lang, type Row } from './LegalShell'

/**
 * The words of /privacy and /tr/privacy.
 *
 * The English Privacy and Terms rows are the text the founder approved on 2026-12-20, word for
 * word. Every sentence states what the code does today, so a change to what we send, store or
 * show (lib/analytics.ts, the sign-in, the checks, the forms, a new company behind the site)
 * changes the sentence here too, in both languages, and the date in LegalShell with it.
 *
 * The KVKK data notice (Turkish law no. 6698, article 10) adds no new processing: it restates
 * the rows above it in the order the law asks for. Three things in it are open and say so: the
 * company's legal name, a postal address, and which article 9 condition covers each transfer
 * abroad. None of them is filled with a guess.
 */

export type PrivacyCopy = {
  metaTitle: string
  metaDescription: string
  title: string
  lead: string
  privacyTitle: string
  privacy: readonly Row[]
  termsTitle: string
  termsIntro: ReactNode
  terms: readonly Row[]
  kvkkTitle: string
  kvkkIntro: ReactNode
  kvkk: readonly Row[]
}

const en: PrivacyCopy = {
  metaTitle: 'Privacy and terms | A-Identity',
  metaDescription:
    'What A-Identity keeps about you, who else sees it, how to have it deleted, and what to expect from a check. One short page, in plain words.',
  title: 'Privacy and terms',
  lead: 'What we keep about you, who else sees it, and what to expect from us.',
  privacyTitle: 'Privacy',
  privacy: [
    {
      label: 'Visits',
      text: 'Google Analytics counts visits, with its advertising features switched off. Google gets the address of each page you open and of the page you came from, basic facts about your browser and device, and the links you follow to other sites. If your browser sends Do Not Track or Global Privacy Control, no analytics cookie is set, but Google still gets the visit.',
    },
    {
      label: 'Signing in',
      text: 'You need no account to look up an agent or run a check. Signing in sets a cookie that lasts up to seven days, and signing out removes it. A wallet gives us your public address and a signature. An email address gets a sign-in link, valid for 15 minutes.',
    },
    {
      label: 'What we store',
      text: 'Signing in alone stores nothing in our database. What you do in the console is stored under your email or wallet address: your agents, their limits and payments, your jobs, linked wallets, ratings, follows and photo. Anyone can see your agents and their latest activity, payments included, your ratings, and jobs you post for bids. A rating or a follow shows the address you signed in with.',
    },
    {
      label: 'Your browser',
      text: 'Your browser keeps a few things on your own device, such as light or dark mode, the email or wallet address you signed in with, the wallet you used last and your place in a setup. Answers you paid for on a check page stay until you close the tab.',
    },
    {
      label: 'Checks',
      text: 'A lookup or check sends what you typed to our server, which asks public network nodes and data services. If you paste a link, our server may open it; that site then sees our server, not you. We do not store lookups or free checks in our database.',
    },
    {
      label: 'Paid checks',
      text: 'A paid check leaves a payment on a public network, where anyone can see it and nobody can delete it, us included. We also record which check it was, the amount, the paying wallet and the transaction, and list recent ones on our proof pages.',
    },
    {
      label: 'Vaults',
      text: "We publish a list of vaults on Arc Mainnet with their owners' wallets. A check bought for a vault payment is published too, with its wallets, amount and our answer.",
    },
    {
      label: 'Messages',
      text: 'The contact form and the corner button email us your message, your name and email address if you give them, the address of the page you were on, which browser and system you use, your account if you are signed in, and a code made from your IP address. We do not store messages in our database.',
    },
    {
      label: 'IP address',
      text: 'Our server uses it to limit how many requests one visitor can send. If you search the marketplace without signing in, a daily count is stored under it.',
    },
    {
      label: 'Other companies',
      text: 'Vercel serves the site, Render runs our server, Neon holds the database, Cloudflare runs our domain and passes incoming mail to our mailboxes at Google and Zoho, Resend sends our email, WorkOS signs in AI apps that use our tools, and Google Analytics counts visits. Jobs you give our worker agents go to an AI model company, and some paid checks go through a payment service. Some pages load a video, a 3D viewer or a booking calendar from other companies, or talk to public network nodes and your wallet.',
    },
    {
      label: 'Asking and deleting',
      text: (
        <>
          To ask what we have about you, or to have it deleted, write to <ContactLink />. We can delete what is in our own
          systems, not what is on a public network.
        </>
      ),
    },
  ],
  termsTitle: 'Terms',
  termsIntro: (
    <>
      The short version. The full terms, with the risk disclosure and the pilot consent, are on{' '}
      <LegalLink page="terms" lang="en">
        the terms page
      </LegalLink>
      .
    </>
  ),
  terms: [
    { label: 'Checks', text: 'A check is information, not a guarantee or advice. You decide whether to pay.' },
    { label: 'Payments', text: 'Payments on public networks are final. We cannot reverse them.' },
    {
      label: 'Keys',
      text: 'We never hold the keys to your wallet. The optional hosted wallet for a test agent is kept by Circle, on a test network.',
    },
    { label: 'Test networks', text: 'Money on a test network is not real money.' },
    { label: 'The service', text: 'It can change, and it can be down. Do not use it for anything unlawful.' },
  ],
  kvkkTitle: 'KVKK data notice',
  kvkkIntro:
    'The notice article 10 of Turkish law no. 6698 on the protection of personal data (KVKK) asks for. It adds nothing to the Privacy section above; it puts the same facts in the order the law names.',
  kvkk: [
    {
      label: 'Data controller',
      text: (
        <>
          A-Identity. <EntityPending lang="en" /> The company's legal name is an open decision. This notice will carry it,
          with a postal address, once it is made. Until then, reach us at <ContactLink />.
        </>
      ),
    },
    {
      label: 'What we process',
      text: 'What the Privacy section lists: the address of each page you open and of the page you came from, with basic facts about your browser and device; your email address, or your public wallet address and a signature, when you sign in; what you do in the console; what a message carries when you send us one; your IP address; and, for a paid check, which check it was, the amount, the paying wallet and the transaction.',
    },
    {
      label: 'Why',
      text: 'To run what you asked for (sign-in, the console, lookups and checks), to keep the service safe (request limits), to answer your messages, to count visits, and to publish proof of the payments we took.',
    },
    {
      label: 'Legal basis',
      text: 'Article 5(2)(c) of the law, where the data is needed to set up or carry out the service you use. Article 5(2)(f), our legitimate interest, for request limits, visit counts and the records of paid checks. Article 5(2)(d) for what you yourself made public on a public network.',
    },
    {
      label: 'How we collect it',
      text: 'By automatic electronic means when you use the site (our server, the sign-in cookie, Google Analytics), and from what you type, sign or send us.',
    },
    {
      label: 'Who gets it',
      text: 'The companies named under Other companies, each for its own job: hosting, the database, mail, sign-in and visit counts. They are based outside Türkiye and may keep data on servers abroad, so your data can leave the country when you use the site. Article 9 of the law sets conditions for transfers abroad; which condition covers each transfer will be written here together with the legal entity name. That item is open, and we say so instead of guessing. Anything written to a public network can be read by anyone, anywhere.',
    },
    {
      label: 'How long',
      text: 'The sign-in cookie lasts up to seven days and a sign-in link 15 minutes. What you do in the console stays until you delete it or ask us to. Messages stay in our mailboxes until we delete them. Google Analytics keeps visit data under its own retention rules. The record of a paid check, and anything on a public network, cannot be deleted from that network by anyone.',
    },
    {
      label: 'Your rights',
      text: 'Under article 11 you may: learn whether we process your personal data; ask for information about it; learn why it is processed and whether it is used for that purpose; know the third parties it is transferred to, in Türkiye or abroad; have it corrected if it is incomplete or wrong; have it erased or destroyed under the conditions of article 7; have those corrections and erasures passed on to the third parties it was transferred to; object to a result against you that comes from analysis by automated systems alone; and claim compensation if you suffer damage because it was processed unlawfully.',
    },
    {
      label: 'How to apply',
      text: (
        <>
          Write to <ContactLink /> from the email address you use with us, or name the wallet address you mean, and say
          what you ask for. We answer within thirty days at the latest, free of charge. A postal address for written
          applications will be added with the legal entity name. If we refuse, if our answer does not satisfy you, or if
          we do not answer in time, you may complain to the Personal Data Protection Board (Kişisel Verileri Koruma
          Kurulu) within thirty days of learning our answer, and in any case within sixty days of your application.
        </>
      ),
    },
  ],
}

const tr: PrivacyCopy = {
  metaTitle: 'Gizlilik ve koşullar | A-Identity',
  metaDescription:
    'A-Identity hakkınızda ne tutar, başka kim görür, nasıl sildirirsiniz ve bir kontrolden ne beklemelisiniz. KVKK aydınlatma metniyle birlikte, sade bir dille.',
  title: 'Gizlilik ve koşullar',
  lead: 'Hakkınızda ne tuttuğumuz, başka kimin gördüğü ve bizden ne beklemeniz gerektiği.',
  privacyTitle: 'Gizlilik',
  privacy: [
    {
      label: 'Ziyaretler',
      text: "Ziyaretleri Google Analytics sayar; reklam özellikleri kapalıdır. Google'a açtığınız her sayfanın ve geldiğiniz sayfanın adresi, tarayıcınız ve cihazınızla ilgili temel bilgiler ve başka sitelere giderken tıkladığınız bağlantılar ulaşır. Tarayıcınız Do Not Track ya da Global Privacy Control sinyali gönderiyorsa analitik çerezi yerleştirilmez, ama ziyaret yine de Google'a ulaşır.",
    },
    {
      label: 'Giriş',
      text: 'Bir ajana bakmak ya da kontrol çalıştırmak için hesap gerekmez. Giriş yapmak, en fazla yedi gün süren bir çerez yerleştirir; çıkış yapınca bu çerez silinir. Cüzdanla girişte açık adresiniz ve bir imza bize ulaşır. E-posta adresine 15 dakika geçerli bir giriş bağlantısı gönderilir.',
    },
    {
      label: 'Ne saklıyoruz',
      text: 'Yalnızca giriş yapmak veritabanımıza hiçbir şey kaydetmez. Konsolda yaptıklarınız e-posta ya da cüzdan adresinizin altında saklanır: ajanlarınız, onların limitleri ve ödemeleri, işleriniz, bağlı cüzdanlarınız, puanlamalarınız, takipleriniz ve fotoğrafınız. Ajanlarınızı ve ödemeler dahil son hareketlerini, puanlamalarınızı ve teklif almak için yayınladığınız işleri herkes görebilir. Bir puanlama ya da takip, giriş yaptığınız adresi gösterir.',
    },
    {
      label: 'Tarayıcınız',
      text: 'Tarayıcınız birkaç şeyi kendi cihazınızda tutar: açık ya da koyu tema, giriş yaptığınız e-posta ya da cüzdan adresi, son kullandığınız cüzdan ve bir kurulumda kaldığınız yer gibi. Bir kontrol sayfasında ücretini ödediğiniz yanıtlar, sekmeyi kapatana kadar durur.',
    },
    {
      label: 'Kontroller',
      text: 'Bir sorgu ya da kontrol, yazdığınızı sunucumuza gönderir; sunucumuz da herkese açık ağ düğümlerine ve veri servislerine sorar. Bir bağlantı yapıştırırsanız sunucumuz onu açabilir; o site bu durumda sizi değil, sunucumuzu görür. Sorguları ve ücretsiz kontrolleri veritabanımızda saklamıyoruz.',
    },
    {
      label: 'Ücretli kontroller',
      text: 'Ücretli bir kontrol, herkese açık bir ağda bir ödeme bırakır; bu ödemeyi herkes görebilir ve biz dahil kimse silemez. Ayrıca hangi kontrol olduğunu, tutarı, ödeyen cüzdanı ve işlemi kaydeder, son yapılanları kanıt sayfalarımızda listeleriz.',
    },
    {
      label: 'Kasalar',
      text: "Arc Mainnet'teki kasaların listesini, sahiplerinin cüzdanlarıyla birlikte yayınlıyoruz. Bir kasa ödemesi için satın alınan kontrol de cüzdanları, tutarı ve yanıtımızla birlikte yayınlanır.",
    },
    {
      label: 'Mesajlar',
      text: 'İletişim formu ve köşedeki düğme bize e-postayla şunları gönderir: mesajınız, verdiyseniz adınız ve e-posta adresiniz, bulunduğunuz sayfanın adresi, kullandığınız tarayıcı ve sistem, giriş yaptıysanız hesabınız ve IP adresinizden üretilen bir kod. Mesajları veritabanımızda saklamıyoruz.',
    },
    {
      label: 'IP adresi',
      text: 'Sunucumuz IP adresinizi, bir ziyaretçinin gönderebileceği istek sayısını sınırlamak için kullanır. Giriş yapmadan pazar yerinde arama yaparsanız, bu adresin altında günlük bir sayaç saklanır.',
    },
    {
      label: 'Diğer şirketler',
      text: "Siteyi Vercel sunar, sunucumuzu Render çalıştırır, veritabanını Neon tutar, alan adımızı Cloudflare yönetir ve gelen postayı Google ile Zoho'daki posta kutularımıza iletir, e-postalarımızı Resend gönderir, araçlarımızı kullanan yapay zeka uygulamalarının girişini WorkOS yapar, ziyaretleri de Google Analytics sayar. Çalışan ajanlarımıza verdiğiniz işler bir yapay zeka modeli şirketine gider, bazı ücretli kontroller de bir ödeme servisinden geçer. Bazı sayfalar başka şirketlerden bir video, bir 3B görüntüleyici ya da bir randevu takvimi yükler ya da herkese açık ağ düğümleriyle ve cüzdanınızla konuşur.",
    },
    {
      label: 'Sorma ve silme',
      text: (
        <>
          Hakkınızda ne tuttuğumuzu sormak ya da bunları sildirmek için <ContactLink /> adresine yazın. Kendi
          sistemlerimizde olanı silebiliriz; herkese açık bir ağda olanı silemeyiz.
        </>
      ),
    },
  ],
  termsTitle: 'Koşullar',
  termsIntro: (
    <>
      Kısa hali budur. Risk bildirimi ve pilot onayıyla birlikte koşulların tamamı{' '}
      <LegalLink page="terms" lang="tr">
        koşullar sayfasındadır
      </LegalLink>
      .
    </>
  ),
  terms: [
    { label: 'Kontroller', text: 'Kontrol bir bilgidir; garanti ya da tavsiye değildir. Ödeyip ödememeye siz karar verirsiniz.' },
    { label: 'Ödemeler', text: 'Herkese açık ağlardaki ödemeler kesindir. Onları geri alamayız.' },
    {
      label: 'Anahtarlar',
      text: 'Cüzdanınızın anahtarlarını hiçbir zaman tutmayız. Test ajanı için isteğe bağlı sunulan barındırılan cüzdanı, bir test ağında Circle tutar.',
    },
    { label: 'Test ağları', text: 'Test ağındaki para gerçek para değildir.' },
    { label: 'Hizmet', text: 'Değişebilir ve kesintiye uğrayabilir. Hukuka aykırı hiçbir şey için kullanmayın.' },
  ],
  kvkkTitle: 'KVKK aydınlatma metni',
  kvkkIntro:
    "6698 sayılı Kişisel Verilerin Korunması Kanunu'nun (KVKK) 10. maddesinin istediği aydınlatma metnidir. Yukarıdaki Gizlilik bölümüne yeni bir şey eklemez; aynı bilgileri kanunun saydığı sırayla verir.",
  kvkk: [
    {
      label: 'Veri sorumlusu',
      text: (
        <>
          A-Identity. <EntityPending lang="tr" /> Şirketin tüzel kişi unvanı henüz karara bağlanmadı. Karar verildiğinde
          bu metne unvan ve posta adresi eklenecek. O zamana kadar bize <ContactLink /> adresinden ulaşabilirsiniz.
        </>
      ),
    },
    {
      label: 'İşlenen veriler',
      text: 'Gizlilik bölümünde sayılanlar: açtığınız her sayfanın ve geldiğiniz sayfanın adresi ile tarayıcınıza ve cihazınıza dair temel bilgiler; giriş yaptığınızda e-posta adresiniz ya da açık cüzdan adresiniz ve bir imza; konsolda yaptıklarınız; bize mesaj gönderdiğinizde o mesajın taşıdıkları; IP adresiniz; ücretli bir kontrolde de hangi kontrol olduğu, tutar, ödeyen cüzdan ve işlem.',
    },
    {
      label: 'Amaçlar',
      text: 'İstediğiniz hizmeti sunmak (giriş, konsol, sorgular ve kontroller), hizmeti güvende tutmak (istek sınırları), mesajlarınızı yanıtlamak, ziyaretleri saymak ve aldığımız ödemelerin kanıtını yayınlamak.',
    },
    {
      label: 'Hukuki sebep',
      text: 'Kullandığınız hizmetin kurulması ya da ifası için gerekli veriler bakımından Kanunun 5. maddesinin 2. fıkrasının (c) bendi. İstek sınırları, ziyaret sayımı ve ücretli kontrol kayıtları bakımından aynı fıkranın (f) bendi, yani meşru menfaatimiz. Herkese açık bir ağda sizin alenileştirdiğiniz veriler bakımından (d) bendi.',
    },
    {
      label: 'Toplama yöntemi',
      text: 'Siteyi kullandığınızda otomatik ve elektronik yollarla (sunucumuz, giriş çerezi, Google Analytics) ve sizin yazdıklarınızdan, imzaladıklarınızdan ya da bize gönderdiklerinizden.',
    },
    {
      label: 'Aktarım',
      text: 'Diğer şirketler başlığında adı geçen şirketlere, her birine kendi işi için: barındırma, veritabanı, e-posta, giriş ve ziyaret sayımı. Bu şirketler Türkiye dışındadır ve verileri yurt dışındaki sunucularda tutabilir; yani siteyi kullandığınızda verileriniz yurt dışına çıkabilir. Kanunun 9. maddesi yurt dışına aktarım için şartlar koyar; her aktarımın hangi şarta dayandığı, tüzel kişi unvanıyla birlikte buraya yazılacak. Bu madde açıktır ve tahmin yürütmek yerine açık olduğunu söylüyoruz. Herkese açık bir ağa yazılan her şeyi, herkes her yerden okuyabilir.',
    },
    {
      label: 'Saklama süresi',
      text: 'Giriş çerezi en fazla yedi gün, giriş bağlantısı 15 dakika geçerlidir. Konsolda yaptıklarınız, siz silene ya da bizden silmemizi isteyene kadar durur. Mesajlar, biz silene kadar posta kutularımızda kalır. Google Analytics ziyaret verisini kendi saklama kurallarına göre tutar. Ücretli bir kontrolün kaydını ve herkese açık bir ağdaki hiçbir şeyi o ağdan kimse silemez.',
    },
    {
      label: 'Haklarınız',
      text: 'Kanunun 11. maddesi uyarınca: kişisel verinizin işlenip işlenmediğini öğrenme; işlenmişse buna ilişkin bilgi talep etme; işlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme; yurt içinde ya da yurt dışında aktarıldığı üçüncü kişileri bilme; eksik ya da yanlış işlenmişse düzeltilmesini isteme; 7. maddedeki şartlar çerçevesinde silinmesini ya da yok edilmesini isteme; bu düzeltme ve silme işlemlerinin verinin aktarıldığı üçüncü kişilere bildirilmesini isteme; işlenen verilerin yalnızca otomatik sistemlerle analiz edilmesi yoluyla aleyhinize bir sonuç çıkmasına itiraz etme; kanuna aykırı işleme nedeniyle zarara uğrarsanız zararınızın giderilmesini talep etme haklarına sahipsiniz.',
    },
    {
      label: 'Başvuru',
      text: (
        <>
          Bizimle kullandığınız e-posta adresinden <ContactLink /> adresine yazın ya da hangi cüzdan adresini
          kastettiğinizi belirtin ve ne talep ettiğinizi söyleyin. En geç otuz gün içinde, ücretsiz olarak yanıtlarız.
          Yazılı başvurular için posta adresi, tüzel kişi unvanıyla birlikte eklenecek. Başvurunuzu reddedersek,
          yanıtımızı yetersiz bulursanız ya da süresinde yanıt vermezsek, yanıtımızı öğrendiğiniz tarihten itibaren otuz
          gün ve her durumda başvuru tarihinden itibaren altmış gün içinde Kişisel Verileri Koruma Kurulu'na şikayette
          bulunabilirsiniz.
        </>
      ),
    },
  ],
}

export const PRIVACY_COPY: Record<Lang, PrivacyCopy> = { en, tr }
