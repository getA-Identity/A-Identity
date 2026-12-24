import { ContactLink, EntityPending, LegalLink } from './links'
import type { Lang, Part } from './pages'

/**
 * The words of /terms and /tr/terms: the risk disclosure first, then the terms of use for the
 * site, the checks, the vault pilot and the Stellar paywall kit, then what a pilot participant
 * agrees to.
 *
 * Each part has an address of its own, so another page can link to it: #risk, #terms,
 * #pilot-consent and #kvkk. The KVKK data notice itself is on the privacy page (/privacy#kvkk),
 * next to the facts it restates; #kvkk here is the row that leads to it.
 *
 * The risk disclosure states five facts and each one is checkable. The vault contract
 * (soroban/contracts/agent-spend-policy) has had no third-party audit. It writes its owner once,
 * in the constructor, and has no entry point that changes the owner or the code. USDC is issued
 * by Circle, which can freeze a balance. The limits on our own Stellar mainnet vault are 1 USDC
 * a day and 0.25 USDC a payment (public/.well-known/stellar.toml). A test network pays in test
 * money and can be reset.
 *
 * These are legal words: a change of look does not change them. Nothing on this page names a
 * company, an address, a court or a lawyer, because none of those is decided: each open item
 * says it is open.
 */

export type TermsCopy = {
  metaTitle: string
  metaDescription: string
  title: string
  lead: string
  parts: readonly Part[]
}

const en: TermsCopy = {
  metaTitle: 'Terms and risk disclosure | A-Identity',
  metaDescription:
    'The risks of an unaudited vault, the terms for the A-Identity site, its checks, the vault pilot and the Stellar paywall kit, and what a pilot participant agrees to.',
  title: 'Terms',
  lead: 'The risks first, then what you can expect from us and what we ask of you.',
  parts: [
    {
      id: 'risk',
      title: 'Risk disclosure',
      stop: 'Risk disclosure',
      intro: 'Read this before you put money into a vault or pay through anything on this site.',
      rows: [
        {
          label: 'No audit',
          text: 'The vault contract has had no third-party audit. We test it ourselves and publish what we find, and that is not an audit. Treat every vault as unaudited software.',
        },
        {
          label: 'The owner is permanent',
          text: 'A vault owner can never be changed. The contract has no way to hand a vault to another owner and no way to replace its code. If you lose the owner key, or every device that holds your passkey, nobody can change the limits, freeze the vault or withdraw from it for you, us included.',
        },
        {
          label: 'USDC can be frozen',
          text: 'Circle, the company that issues USDC, can freeze USDC balances, and that includes the balance of a vault. We cannot prevent it and we cannot undo it.',
        },
        {
          label: 'Small limits, on purpose',
          text: 'The limits on mainnet are small on purpose. Our own Stellar mainnet vault is capped at 1 USDC a day and 0.25 USDC a payment, because the contract is unaudited. Put in only what you can afford to lose.',
        },
        {
          label: 'Test money',
          text: 'Money on a test network has no value. A test network can also be reset, and what was on it is then gone.',
        },
        {
          label: 'No way back',
          text: 'A payment on a public network is final. Nobody can reverse it, us included.',
        },
      ],
    },
    {
      id: 'terms',
      title: 'Terms of use',
      stop: 'Terms of use',
      intro: 'These cover this site, the checks, the vault pilot and the Stellar paywall kit. Using any of them means you accept them.',
      rows: [
        {
          label: 'Who we are',
          text: (
            <>
              A-Identity, the team that builds this site. <EntityPending lang="en" />
            </>
          ),
        },
        { label: 'The site', text: 'It can change, and it can be down. Do not use it for anything unlawful.' },
        {
          label: 'Checks',
          text: 'A check is information, not a guarantee or advice. You decide whether to pay. ALLOW, WARN and DENY are our reading of public data at the moment you ask. WARN means we know too little about the payee, not that the payee is clean.',
        },
        {
          label: 'Payments',
          text: 'Payments on public networks are final. We cannot reverse them. A paid check costs the price shown before you pay.',
        },
        {
          label: 'Keys',
          text: 'We never hold the keys to your wallet. The optional hosted wallet for a test agent is kept by Circle, on a test network.',
        },
        {
          label: 'Vaults',
          text: (
            <>
              A vault is a contract on a public network, and its owner is you. Only the owner key can change its limits,
              freeze it or withdraw from it. The pilot runs as{' '}
              <LegalLink page="terms" lang="en" hash="pilot-consent">
                Pilot consent
              </LegalLink>{' '}
              below describes.
            </>
          ),
        },
        {
          label: 'Paywall kit',
          text: (
            <>
              The Stellar paywall kit (<span data-names>@a-identity/stellar-paywall</span>) is open-source code, provided as it is and without warranty, under the license published with it. You run it on your own server and are paid on your own account. What you sell with it, and to whom, is your responsibility.
            </>
          ),
        },
        { label: 'Test networks', text: 'Money on a test network is not real money.' },
        {
          label: 'What we are not',
          text: 'We hold no license as a bank, an exchange or a payment institution, and we are not a Stellar anchor. We do not exchange currencies, and we give no investment, legal or tax advice.',
        },
        {
          label: 'Your own risk',
          text: 'You use the site, the checks, a vault and the kit at your own risk. We work with care, but we promise no result, and as far as the law allows we are not liable for money lost through a payment or a transaction you chose to make.',
        },
        {
          label: 'Law and disputes',
          text: (
            <>
              Which law and which courts apply will be written here together with the legal entity name. Until then, write to
              us first: <ContactLink />.
            </>
          ),
        },
        { label: 'Changes', text: 'When these terms change, the date at the top of the page changes with them.' },
      ],
    },
    {
      id: 'pilot-consent',
      title: 'Pilot consent',
      stop: 'Pilot consent',
      intro:
        'Taking part in the vault pilot means you have read the risk disclosure above and agree to what follows.',
      rows: [
        {
          label: 'It is a pilot',
          text: 'You are trying unaudited software while it is still being built. You use small amounts, and only money you can afford to lose.',
        },
        {
          label: 'Your keys',
          text: 'You hold your own key or passkey. We never see it and we cannot recover it.',
        },
        {
          label: 'It is public',
          text: 'Your vault, the address of its owner and its transactions are on a public network, where anyone can read them. We may list them on our proof pages and in our public reports. We do not publish your name unless you tell us we may.',
        },
        {
          label: 'What we note',
          text: 'If you join a session with us, we may note what worked and what did not, and use it to improve the product. We quote you only without your name, unless you agree otherwise.',
        },
        {
          label: 'No payment',
          text: 'We do not pay or reward you for taking part.',
        },
        {
          label: 'Leaving',
          text: 'You can stop at any time. Freezing the vault and withdrawing your money are things you do yourself, with your own key. You can ask us to delete what is in our own systems; what is on a public network stays there.',
        },
        {
          label: 'Who can take part',
          text: 'You are an adult, and using this is lawful where you live.',
        },
      ],
    },
    {
      id: 'kvkk',
      title: 'Personal data',
      stop: 'Personal data',
      rows: [
        {
          label: 'KVKK data notice',
          text: (
            <>
              What we keep about you, and the data notice under Turkish law no. 6698 (KVKK), are on{' '}
              <LegalLink page="privacy" lang="en" hash="kvkk">
                the privacy page
              </LegalLink>
              .
            </>
          ),
        },
      ],
    },
  ],
}

const tr: TermsCopy = {
  metaTitle: 'Koşullar ve risk bildirimi | A-Identity',
  metaDescription:
    'Denetlenmemiş bir kasanın riskleri; A-Identity sitesinin, kontrollerin, kasa pilotunun ve Stellar ödeme duvarı kitinin koşulları; pilota katılanın neyi kabul ettiği.',
  title: 'Koşullar',
  lead: 'Önce riskler, sonra bizden ne bekleyebileceğiniz ve sizden ne istediğimiz.',
  parts: [
    {
      id: 'risk',
      title: 'Risk bildirimi',
      stop: 'Risk bildirimi',
      intro: 'Bir kasaya para koymadan ya da bu sitedeki herhangi bir yoldan ödeme yapmadan önce bunu okuyun.',
      rows: [
        {
          label: 'Denetim yok',
          text: 'Kasa sözleşmesi bağımsız bir üçüncü taraf denetiminden geçmedi. Onu kendimiz test ediyor ve bulduklarımızı yayınlıyoruz; bu bir denetim değildir. Her kasayı denetlenmemiş yazılım olarak görün.',
        },
        {
          label: 'Sahip kalıcıdır',
          text: 'Bir kasanın sahibi hiçbir zaman değiştirilemez. Sözleşmede kasayı başka bir sahibe devretmenin de kodunu değiştirmenin de yolu yoktur. Sahip anahtarını ya da geçiş anahtarınızı (passkey) taşıyan bütün cihazları kaybederseniz, biz dahil kimse sizin yerinize limitleri değiştiremez, kasayı donduramaz ya da kasadan para çekemez.',
        },
        {
          label: 'USDC dondurulabilir',
          text: "USDC'yi çıkaran şirket olan Circle, USDC bakiyelerini dondurabilir; buna bir kasanın bakiyesi de dahildir. Bunu engelleyemeyiz ve geri alamayız.",
        },
        {
          label: 'Limitler bilerek küçük',
          text: 'Ana ağdaki limitler bilerek küçük tutuluyor. Kendi Stellar ana ağ kasamızın sınırı günde 1 USDC ve ödeme başına 0,25 USDC; çünkü sözleşme denetlenmedi. Yalnızca kaybetmeyi göze alabileceğiniz kadar para koyun.',
        },
        {
          label: 'Test parası',
          text: 'Test ağındaki paranın hiçbir değeri yoktur. Bir test ağı sıfırlanabilir de; o zaman üzerinde ne varsa gider.',
        },
        {
          label: 'Geri dönüş yok',
          text: 'Herkese açık bir ağdaki ödeme kesindir. Biz dahil kimse onu geri alamaz.',
        },
      ],
    },
    {
      id: 'terms',
      title: 'Kullanım koşulları',
      stop: 'Kullanım koşulları',
      intro:
        'Bu koşullar bu siteyi, kontrolleri, kasa pilotunu ve Stellar ödeme duvarı kitini kapsar. Bunlardan herhangi birini kullanmak, koşulları kabul ettiğiniz anlamına gelir.',
      rows: [
        {
          label: 'Biz kimiz',
          text: (
            <>
              A-Identity, bu siteyi geliştiren ekip. <EntityPending lang="tr" />
            </>
          ),
        },
        { label: 'Site', text: 'Değişebilir ve kesintiye uğrayabilir. Hukuka aykırı hiçbir şey için kullanmayın.' },
        {
          label: 'Kontroller',
          text: 'Kontrol bir bilgidir; garanti ya da tavsiye değildir. Ödeyip ödememeye siz karar verirsiniz. ALLOW, WARN ve DENY, sorduğunuz andaki herkese açık veriyi bizim nasıl okuduğumuzu gösterir. WARN, ödeme alacak taraf hakkında çok az şey bildiğimiz anlamına gelir; o tarafın temiz olduğu anlamına gelmez.',
        },
        {
          label: 'Ödemeler',
          text: 'Herkese açık ağlardaki ödemeler kesindir. Onları geri alamayız. Ücretli bir kontrolün bedeli, ödemeden önce gösterilen fiyattır.',
        },
        {
          label: 'Anahtarlar',
          text: 'Cüzdanınızın anahtarlarını hiçbir zaman tutmayız. Test ajanı için isteğe bağlı sunulan barındırılan cüzdanı, bir test ağında Circle tutar.',
        },
        {
          label: 'Kasalar',
          text: (
            <>
              Kasa, herkese açık bir ağdaki bir sözleşmedir ve sahibi sizsiniz. Limitlerini yalnızca sahip anahtarı
              değiştirebilir, kasayı yalnızca o dondurabilir ve kasadan yalnızca o para çekebilir. Pilot, aşağıdaki{' '}
              <LegalLink page="terms" lang="tr" hash="pilot-consent">
                Pilot onayı
              </LegalLink>{' '}
              bölümünde anlatıldığı gibi yürür.
            </>
          ),
        },
        {
          label: 'Ödeme duvarı kiti',
          text: (
            <>
              Stellar ödeme duvarı kiti (<span data-names>@a-identity/stellar-paywall</span>) açık kaynak koddur; olduğu gibi, garanti verilmeden ve birlikte yayınlanan lisansla sunulur. Kiti kendi sunucunuzda çalıştırır, ödemeyi kendi hesabınıza alırsınız. Onunla ne sattığınız ve kime sattığınız sizin sorumluluğunuzdadır.
            </>
          ),
        },
        { label: 'Test ağları', text: 'Test ağındaki para gerçek para değildir.' },
        {
          label: 'Ne değiliz',
          text: 'Banka, borsa ya da ödeme kuruluşu lisansımız yoktur ve bir Stellar anchor kuruluşu değiliz. Para birimi değişimi yapmayız; yatırım, hukuk ya da vergi tavsiyesi vermeyiz.',
        },
        {
          label: 'Risk sizdedir',
          text: 'Siteyi, kontrolleri, kasayı ve kiti kendi sorumluluğunuzda kullanırsınız. İşimizi özenle yaparız ama hiçbir sonuç vaat etmeyiz; yapmayı sizin seçtiğiniz bir ödeme ya da işlem yüzünden kaybedilen paradan, hukukun izin verdiği ölçüde sorumlu değiliz.',
        },
        {
          label: 'Hukuk ve uyuşmazlık',
          text: (
            <>
              Hangi hukukun ve hangi mahkemelerin geçerli olacağı, tüzel kişi unvanıyla birlikte buraya yazılacak. O zamana
              kadar önce bize yazın: <ContactLink />.
            </>
          ),
        },
        { label: 'Değişiklikler', text: 'Bu koşullar değiştiğinde sayfanın başındaki tarih de değişir.' },
      ],
    },
    {
      id: 'pilot-consent',
      title: 'Pilot onayı',
      stop: 'Pilot onayı',
      intro:
        'Kasa pilotuna katılmak, yukarıdaki risk bildirimini okuduğunuz ve aşağıdakileri kabul ettiğiniz anlamına gelir.',
      rows: [
        {
          label: 'Bu bir pilot',
          text: 'Henüz geliştirilmekte olan, denetlenmemiş bir yazılımı deniyorsunuz. Küçük tutarlar ve yalnızca kaybetmeyi göze alabileceğiniz para kullanırsınız.',
        },
        {
          label: 'Anahtarlarınız',
          text: 'Anahtarınızı ya da geçiş anahtarınızı (passkey) siz tutarsınız. Biz onu hiç görmeyiz ve kurtaramayız.',
        },
        {
          label: 'Herkese açık',
          text: 'Kasanız, sahibinin adresi ve işlemleri herkese açık bir ağdadır; herkes okuyabilir. Bunları kanıt sayfalarımızda ve kamuya açık raporlarımızda listeleyebiliriz. Siz izin vermedikçe adınızı yayınlamayız.',
        },
        {
          label: 'Not aldıklarımız',
          text: 'Bizimle bir oturuma katılırsanız neyin işlediğini, neyin işlemediğini not alabilir ve bunu ürünü iyileştirmek için kullanabiliriz. Siz aksini kabul etmedikçe sözlerinizi yalnızca adınız olmadan aktarırız.',
        },
        {
          label: 'Ödeme yok',
          text: 'Katılımınız için size ödeme yapmayız ve ödül vermeyiz.',
        },
        {
          label: 'Ayrılma',
          text: 'İstediğiniz an bırakabilirsiniz. Kasayı dondurmak ve paranızı çekmek, kendi anahtarınızla sizin yaptığınız işlemlerdir. Kendi sistemlerimizde olanı silmemizi isteyebilirsiniz; herkese açık bir ağda olan orada kalır.',
        },
        {
          label: 'Kimler katılabilir',
          text: 'Reşitsiniz ve bunu kullanmanız bulunduğunuz yerde hukuka uygundur.',
        },
      ],
    },
    {
      id: 'kvkk',
      title: 'Kişisel veriler',
      stop: 'Kişisel veriler',
      rows: [
        {
          label: 'KVKK aydınlatma metni',
          text: (
            <>
              Hakkınızda ne tuttuğumuz ve 6698 sayılı Kanun (KVKK) kapsamındaki aydınlatma metni{' '}
              <LegalLink page="privacy" lang="tr" hash="kvkk">
                gizlilik sayfasındadır
              </LegalLink>
              .
            </>
          ),
        },
      ],
    },
  ],
}

export const TERMS_COPY: Record<Lang, TermsCopy> = { en, tr }
