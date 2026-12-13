import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { ArrowRight, ArrowUpRight, Check, ChevronRight, Globe2, Info, MonitorPlay, Play, Search, ShieldCheck, Sparkles, Tv, X } from 'lucide-react';
import * as Dialog from '@radix-ui/react-dialog';
import hero from '@/assets/hero.asset.json';
import { titles, filterTitles, type CatalogTitle } from '@/lib/catalog';

export const Route = createFileRoute('/')({
  validateSearch: z.object({ category: z.string().default('all').catch('all'), q: z.string().default('').catch(''), lang: z.string().default('pt').catch('pt') }),
  head: () => ({ meta: [
    { title: 'linux — Um mundo de histórias' },
    { name: 'description', content: 'Explore o universo linux: cinema, séries e documentários em um catálogo internacional demonstrativo.' },
    { property: 'og:title', content: 'linux — Um mundo de histórias' },
    { property: 'og:description', content: 'Cinema, séries e documentários. Descubra sua próxima grande história.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: Index,
});

function Index() {
  const { category, q, lang } = Route.useSearch();
  const navigate = Route.useNavigate();
  const en = lang === 'en';
  const [ready, setReady] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selected, setSelected] = useState<CatalogTitle | null>(null);
  useEffect(() => setReady(true), []);
  const t = (pt: string, english: string) => en ? english : pt;
  const categories = [{ id: 'all', label: t('Todos', 'All') }, { id: 'movies', label: t('Filmes', 'Movies') }, { id: 'series', label: t('Séries', 'Series') }, { id: 'documentary', label: t('Documentários', 'Documentaries') }];
  const active = categories.some(c => c.id === category) ? category : 'all';
  const filtered = filterTitles(active, q);
  const showFeatured = () => setSelected(titles[0] ?? null);

  return (
    <div className="cinema-site">
      <header className="site-header">
        <Link to="/" search={{ category: 'all', q: '', lang }} className="wordmark" aria-label="linux início">linux<span>.</span></Link>
        <nav aria-label={t('Navegação principal', 'Main navigation')} className="main-nav">
          <Link to="/" search={{ category: 'all', q: '', lang }} className={active === 'all' ? 'nav-active' : ''}>{t('Descobrir', 'Discover')}</Link>
          <Link to="/" search={{ category: 'movies', q: '', lang }} className={active === 'movies' ? 'nav-active' : ''}>{t('Filmes', 'Movies')}</Link>
          <Link to="/" search={{ category: 'series', q: '', lang }} className={active === 'series' ? 'nav-active' : ''}>{t('Séries', 'Series')}</Link>
          <a href="#universo">{t('Universo linux', 'linux universe')}</a>
        </nav>
        <div className="header-actions">
          {ready && <button className="icon-button" aria-label={t('Pesquisar títulos', 'Search titles')} onClick={() => setSearchOpen(!searchOpen)}><Search size={20} /></button>}
          <div className="language-control"><Globe2 size={16} /><select aria-label="Idioma / Language" value={en ? 'en' : 'pt'} onChange={e => navigate({ search: prev => ({ ...prev, lang: e.target.value }) })}><option value="pt">PT</option><option value="en">EN</option></select></div>
          <a href="#catalogo" className="header-cta">{t('Explorar catálogo', 'Explore catalog')}<ArrowUpRight size={15} /></a>
        </div>
      </header>
      {searchOpen && <div className="search-bar"><Search size={20} /><input autoFocus aria-label={t('Buscar no catálogo', 'Search the catalog')} placeholder={t('Qual história você procura?', 'What story are you looking for?')} value={q} onChange={e => navigate({ search: prev => ({ ...prev, q: e.target.value }), replace: true })} /><button className="icon-button" aria-label={t('Fechar pesquisa', 'Close search')} onClick={() => { setSearchOpen(false); navigate({ search: prev => ({ ...prev, q: '' }) }); }}><X size={20} /></button></div>}

      <main>
        <section className="cinema-hero" aria-label={t('Destaque do catálogo', 'Featured title')}>
          <img className="hero-image" src={hero.url} alt={t('Explorador diante de um eclipse em um planeta distante', 'Explorer facing an eclipse on a distant planet')} width={1792} height={1008} fetchPriority="high" />
          <div className="hero-shade" />
          <div className="hero-content">
            <div className="eyebrow"><span className="tiny-line" />{t('HISTÓRIAS SEM FRONTEIRAS', 'STORIES WITHOUT BORDERS')}</div>
            <p className="hero-intro">{t('Um universo inteiro.', 'An entire universe.')}<br />{t('Uma nova descoberta.', 'A new discovery.')}</p>
            <h1><span>BEYOND THE</span>ORBIT<span className="title-period">.</span></h1>
            <div className="hero-meta"><span>2026</span><span className="age-label">12</span><span>2h 08min</span><span>{t('Ficção científica', 'Sci-fi')}</span><span className="quality-label">4K</span></div>
            <p className="hero-description">{t('O desconhecido não é o fim. É só o começo. Embarque em uma jornada que vai além de tudo que você já imaginou.', 'The unknown is not the end. It is only the beginning. Embark on a journey beyond anything you have ever imagined.')}</p>
            <div className="hero-buttons"><button className="primary-button" onClick={showFeatured}><Play size={17} fill="currentColor" />{t('Conhecer a história', 'Discover the story')}</button><button className="secondary-button" onClick={showFeatured}><Info size={18} />{t('Mais informações', 'More information')}</button></div>
            <p className="feature-note">{t('EM DESTAQUE NO UNIVERSO LINUX', 'FEATURED IN THE LINUX UNIVERSE')}</p>
          </div>
          <div className="cinema-signature"><span>LINUX ORIGINAL COLLECTION</span><span className="signature-line" /><span>VOL. 01 — 2026</span></div>
          <div className="hero-bottom"><span className="hero-index">01 <span>/ COLLECTION</span></span><span className="hero-bottom-copy">{t('Sua próxima grande história começa aqui.', 'Your next great story starts here.')}</span><a href="#catalogo" aria-label={t('Ir para o catálogo', 'Go to catalog')}><ArrowRight size={20} /></a></div>
        </section>

        <div className="experience-strip"><span><Globe2 />{t('Histórias de todo o mundo', 'Stories from around the world')}</span><span><MonitorPlay />{t('Cinema em cada tela', 'Cinema on every screen')}</span><span><Sparkles />{t('Descobertas que inspiram', 'Discoveries that inspire')}</span><span><ShieldCheck />{t('Conteúdo com direitos respeitados', 'Content with rights respected')}</span></div>

        <section id="catalogo" className="catalog-section section-wrap">
          <div className="section-heading"><div><p className="section-kicker"><span className="section-number">01 /</span> {t('ENCONTRE SUA PRÓXIMA HISTÓRIA', 'FIND YOUR NEXT STORY')}</p><h2>{q ? t('Resultados da busca', 'Search results') : t('Vale a pena descobrir', 'Worth discovering')}<span className="text-primary">.</span></h2></div><span className="catalog-count">{t('UMA SELEÇÃO, INFINITAS POSSIBILIDADES', 'ONE SELECTION, ENDLESS POSSIBILITIES')}</span></div>
          <div className="catalog-toolbar"><div className="category-tabs" aria-label={t('Categorias', 'Categories')}>{categories.map(c => <Link key={c.id} to="/" search={{ category: c.id, q, lang }} className={active === c.id ? 'category-tab selected' : 'category-tab'}>{c.label}</Link>)}</div><span className="demo-label"><span />{t('Catálogo demonstrativo', 'Demo catalog')}</span></div>
          <div className="poster-grid">{filtered.map((film, i) => <button className="film-card" key={film.id} onClick={() => setSelected(film)} aria-label={`${t('Ver detalhes de', 'View details for')} ${film.title}`}><div className={`poster poster-${film.id}`}><img src={film.image} alt="" width={384} height={1024} loading="lazy" /><div className="poster-shade" /><span className="poster-tag">{film.category === 'series' ? t('SÉRIE', 'SERIES') : film.category === 'documentary' ? t('DOCUMENTÁRIO', 'DOCUMENTARY') : t('FILME', 'MOVIE')}</span><div className="poster-type"><span>{film.subtitle}</span><strong>{film.display}</strong></div><span className="card-open"><ArrowUpRight size={20} /></span><span className="poster-number">0{i + 1}</span></div><div className="card-info"><h3>{film.title}</h3><span className="quality-label">4K</span></div><p className="card-meta">{film.year}<span>•</span>{film.genre[en ? 1 : 0]}<span>•</span><span className="age-label">{film.rating}</span></p></button>)}</div>
          {filtered.length === 0 && <div className="empty-state"><Search size={30} /><h3>{t('Nenhuma história encontrada', 'No stories found')}</h3><p>{t('Tente outro título ou escolha outra categoria.', 'Try another title or choose another category.')}</p><Link to="/" search={{ category: 'all', q: '', lang }}>{t('Ver todos os títulos', 'View all titles')}<ArrowRight size={16} /></Link></div>}
        </section>

        <section className="editorial-feature section-wrap"><img src={hero.url} alt="" width={1792} height={1008} loading="lazy" /><div className="editorial-overlay" /><div className="editorial-content"><p className="section-kicker">{t("A EXPERIÊNCIA LINUX", "THE LINUX EXPERIENCE")}</p><h2>{t("Não apenas assistir.", "Not just watching.")}<br /><em>{t("Sentir cada história.", "Feeling every story.")}</em></h2><p>{t("Histórias que ficam com você, muito depois dos créditos finais.", "Stories that stay with you, long after the final credits.")}</p><button className="editorial-button" onClick={showFeatured}>{t("Entre nessa história", "Step into the story")}<ArrowUpRight size={22} /></button></div><span className="editorial-caption">BEYOND THE ORBIT · 2026</span></section>

        <section id="universo" className="universe-section section-wrap"><div className="universe-copy"><p className="section-kicker">{t('BEM-VINDO AO UNIVERSO LINUX', 'WELCOME TO THE LINUX UNIVERSE')}</p><h2>{t('Mais que uma tela.', 'More than a screen.')}<br /><span>{t('Um mundo de histórias.', 'A world of stories.')}</span></h2><p>{t('Do primeiro minuto aos créditos finais. Descubra narrativas que conectam culturas, despertam emoções e levam você a novos lugares.', 'From the opening minute to the final credits. Discover stories that connect cultures, spark emotions and take you somewhere new.')}</p><a href="#catalogo" className="text-link">{t('Encontre sua próxima descoberta', 'Find your next discovery')}<ArrowRight size={18} /></a></div><div className="universe-features"><div><Globe2 /><h3>{t('Sem fronteiras', 'Without borders')}</h3><p>{t('Uma seleção com olhar internacional.', 'A selection with an international perspective.')}</p></div><div><Tv /><h3>{t('Do seu jeito', 'Your way')}</h3><p>{t('Explore no celular, computador ou tablet.', 'Explore on your phone, computer or tablet.')}</p></div><div><Check /><h3>{t('Cada história importa', 'Every story matters')}</h3><p>{t('Cinema, séries e natureza em um só lugar.', 'Cinema, series and nature in one place.')}</p></div></div></section>
        <section className="closing-banner section-wrap"><span className="closing-icon"><Play fill="currentColor" size={22} /></span><div><h2>{t('O que você vai descobrir hoje?', 'What will you discover today?')}</h2><p>{t('Toda grande experiência começa com uma boa história.', 'Every great experience begins with a good story.')}</p></div><a href="#catalogo" className="primary-button">{t('Explorar o universo', 'Explore the universe')}<ChevronRight size={17} /></a></section>
      </main>
      <footer className="site-footer section-wrap"><div className="footer-top"><Link to="/" search={{ category: 'all', q: '', lang }} className="wordmark">linux<span>.</span></Link><p>{t('Histórias sem fronteiras.', 'Stories without borders.')}</p><a href="#catalogo">{t('Catálogo', 'Catalog')}<ArrowUpRight size={14} /></a><a href="#universo">{t('Sobre a linux', 'About linux')}<ArrowUpRight size={14} /></a></div><div className="footer-bottom"><span>© {new Date().getFullYear()} linux. {t('Todos os direitos reservados.', 'All rights reserved.')}</span><p>{t('Títulos e imagens ilustrativos. Reprodução não disponível. O catálogo real depende de licenciamento e disponibilidade regional.', 'Illustrative titles and images. Playback unavailable. The real catalog depends on licensing and regional availability.')}</p></div></footer>
      <Dialog.Root open={selected !== null} onOpenChange={open => { if (!open) setSelected(null); }}><Dialog.Portal><Dialog.Overlay className="modal-overlay" /><Dialog.Content className="title-modal">{selected && <><img src={selected.image} alt="" className="modal-image" width={384} height={1024} /><div className="modal-copy"><p className="section-kicker">{t('PRÉVIA DO CATÁLOGO', 'CATALOG PREVIEW')}</p><Dialog.Title>{selected.title}</Dialog.Title><p className="modal-meta">{selected.year} · {selected.genre[en ? 1 : 0]} · {selected.rating}</p><Dialog.Description>{selected.description[en ? 1 : 0]}</Dialog.Description><div className="preview-notice"><Info size={19} /><p>{t('Esta é uma apresentação demonstrativa. O título é fictício e não há reprodução disponível. Envie seu catálogo licenciado para apresentar os conteúdos reais.', 'This is a demo presentation. The title is fictional and playback is not available. Provide your licensed catalog to display real content.')}</p></div><Dialog.Close className="secondary-button">{t('Voltar ao catálogo', 'Back to catalog')}<ArrowRight size={16} /></Dialog.Close></div><Dialog.Close className="modal-close icon-button" aria-label={t('Fechar detalhes', 'Close details')}><X size={20} /></Dialog.Close></>}</Dialog.Content></Dialog.Portal></Dialog.Root>
    </div>
  );
}
