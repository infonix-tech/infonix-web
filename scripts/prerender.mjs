// Postbuild prerender: generate a static HTML file per route with unique
// <title>, description, canonical and social tags baked into the HTML so
// search engines see correct, non-duplicate metadata before JavaScript runs.
//
// Runs after `vite build`. Uses dist/index.html as the template and writes
// dist/<route>/index.html for each non-home route. The home route keeps the
// original dist/index.html (already has the correct homepage meta).
//
// Also writes dist/sitemap.xml from the same route list, so every page that
// gets prerendered is automatically listed in the sitemap.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SITE = 'https://infonixsolutions.co.uk';
const SUFFIX = ' | Infonix Solutions';
const DEFAULT_IMAGE = `${SITE}/sketch-hero.png`;
const BUILD_DATE = new Date().toISOString().slice(0, 10);

// Single source of truth for per-route static meta (mirrors each page's useSEO).
// Blog posts carry `article` (published date + headline/description used in
// the BlogPosting structured data — keep in sync with blogPostingJsonLd calls).
const routes = {
    services: {
        title: 'Software, Web & Automation Services',
        description:
            'Software development, web design, AI chatbots and business automation for UK businesses. Fixed prices and a UK-based team since 2018. Free quote.',
        priority: 0.9,
    },
    'uk-software-development-company': {
        title: 'UK Software Development Company',
        description:
            'UK software development company building custom software, web apps, AI and automation. UK-based team, fixed pricing, since 2018. Get a free quote.',
        priority: 0.9,
    },
    'software-solutions-liverpool': {
        title: 'Software Solutions Liverpool',
        description:
            'Software, web and business solutions in Liverpool: custom software, websites, AI chatbots and automation for Merseyside businesses. Free quote.',
        priority: 0.9,
    },
    projects: {
        title: 'Software & Web Projects Portfolio',
        description:
            'Software and web projects by Infonix Solutions, including Swiftly, GiftGrow, HighStreetDeals and Autism Connect Hub. Custom builds for UK businesses.',
        priority: 0.9,
    },
    about: {
        title: 'About Us — UK Software Agency, Chester',
        description:
            'UK software agency founded in Chester in 2018, serving Liverpool and the North West. A team of 20 building software, websites and automation.',
        priority: 0.8,
    },
    industries: {
        title: 'Industries We Serve — Software & Web',
        description:
            'Websites, AI chatbots and automation for trades, hospitality, health, retail and events businesses across Liverpool, the North West and the UK.',
        priority: 0.8,
    },
    contact: {
        title: 'Contact Us — Free Software Quote',
        description:
            'Get a free quote for software, web or automation work. Call 01244 840089 or email hello@infonixsolutions.co.uk. Serving Liverpool and the UK.',
        priority: 0.7,
    },
    blog: {
        title: 'Blog — Software & Digital Growth Tips',
        description:
            'Practical advice for UK businesses on software, websites, AI chatbots, local SEO and digital growth from the Infonix Solutions team.',
        priority: 0.7,
        changefreq: 'weekly',
    },
    'blog/uk-software-companies-guide': {
        title: 'UK Software Companies: 2026 Guide',
        description:
            'How to choose a UK software company: what to look for, typical costs, questions to ask and red flags to avoid. A practical guide for business owners.',
        priority: 0.7,
        article: {
            published: '2026-06-23',
            headline: 'The Complete Guide to UK Software Companies in 2026',
            description:
                'Discover how to choose the right UK software company for your business. Compare options, understand costs, and see why local development teams deliver better results.',
        },
    },
    'blog/failing-business-solutions': {
        title: 'Failing Business Solutions That Work',
        description:
            'Is your business struggling? See how custom software, automation and a better website help failing businesses cut costs and win customers again.',
        priority: 0.7,
        article: {
            published: '2026-06-23',
            headline: 'Failing Business Solutions: How Software & Automation Can Save Your Company',
            description:
                'Is your business struggling? Discover how custom software, automation, and digital tools help failing businesses turn things around.',
        },
    },
    'blog/infonix-solutions-uk': {
        title: 'Infonix Solutions UK: Software & Web',
        description:
            'Infonix Solutions is a UK software company in Chester building custom software, websites, AI chatbots and automation for businesses since 2018.',
        priority: 0.7,
        article: {
            published: '2026-06-23',
            headline: 'Infonix Solutions UK — Software, Web & Business Solutions',
            description:
                'Infonix Solutions is a UK software company based in Chester delivering custom software, websites, AI and automation.',
        },
    },
};

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const replaceTag = (html, regex, replacement, label, route) => {
    if (!regex.test(html)) {
        console.warn(`  ⚠ ${route}: could not find ${label} to replace`);
        return html;
    }
    return html.replace(regex, replacement);
};

// Mirrors blogPostingJsonLd() in src/hooks/useSEO.ts. The script id matches the
// one useSEO uses, so the client replaces it instead of duplicating it.
const articleJsonLd = (path, meta) => {
    const url = `${SITE}/${path}`;
    const data = [
        {
            '@context': 'https://schema.org',
            '@type': 'BlogPosting',
            '@id': `${url}#article`,
            headline: meta.article.headline,
            description: meta.article.description,
            image: DEFAULT_IMAGE,
            url,
            mainEntityOfPage: { '@type': 'WebPage', '@id': url },
            datePublished: meta.article.published,
            dateModified: meta.article.modified ?? meta.article.published,
            inLanguage: 'en-GB',
            author: { '@type': 'Organization', name: 'Infonix Solutions', url: SITE },
            publisher: { '@id': `${SITE}/#organization` },
            isPartOf: { '@id': `${SITE}/#website` },
        },
        {
            '@context': 'https://schema.org',
            '@type': 'BreadcrumbList',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
                { '@type': 'ListItem', position: 2, name: 'Blog', item: `${SITE}/blog` },
                { '@type': 'ListItem', position: 3, name: meta.article.headline, item: url },
            ],
        },
    ];
    // Escape "<" so the JSON can never close the <script> element early.
    return `<script type="application/ld+json" id="page-jsonld">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
};

const template = readFileSync(join(DIST, 'index.html'), 'utf8');

let count = 0;
for (const [path, meta] of Object.entries(routes)) {
    const fullTitle = esc(`${meta.title}${SUFFIX}`);
    const desc = esc(meta.description);
    const url = `${SITE}/${path}`;

    let html = template;
    html = replaceTag(html, /<title>[\s\S]*?<\/title>/, `<title>${fullTitle}</title>`, 'title', path);
    html = replaceTag(html, /<meta\s+name="description"\s+content="[\s\S]*?"\s*\/?>/, `<meta name="description" content="${desc}" />`, 'description', path);
    html = replaceTag(html, /<link\s+rel="canonical"\s+href="[\s\S]*?"\s*\/?>/, `<link rel="canonical" href="${url}" />`, 'canonical', path);
    html = replaceTag(html, /<meta\s+property="og:title"\s+content="[\s\S]*?"\s*\/?>/, `<meta property="og:title" content="${fullTitle}" />`, 'og:title', path);
    html = replaceTag(html, /<meta\s+property="og:description"\s+content="[\s\S]*?"\s*\/?>/, `<meta property="og:description" content="${desc}" />`, 'og:description', path);
    html = replaceTag(html, /<meta\s+property="og:url"\s+content="[\s\S]*?"\s*\/?>/, `<meta property="og:url" content="${url}" />`, 'og:url', path);
    html = replaceTag(html, /<meta\s+name="twitter:title"\s+content="[\s\S]*?"\s*\/?>/, `<meta name="twitter:title" content="${fullTitle}" />`, 'twitter:title', path);
    html = replaceTag(html, /<meta\s+name="twitter:description"\s+content="[\s\S]*?"\s*\/?>/, `<meta name="twitter:description" content="${desc}" />`, 'twitter:description', path);

    if (meta.article) {
        const modified = meta.article.modified ?? meta.article.published;
        html = replaceTag(html, /<meta\s+property="og:type"\s+content="[\s\S]*?"\s*\/?>/, `<meta property="og:type" content="article" />`, 'og:type', path);
        html = html.replace(
            '</head>',
            `    <meta property="article:published_time" content="${meta.article.published}" />\n` +
                `    <meta property="article:modified_time" content="${modified}" />\n` +
                `    <meta property="article:author" content="Infonix Solutions" />\n` +
                `    ${articleJsonLd(path, meta)}\n` +
                `  </head>`,
        );
    }

    const outDir = join(DIST, path);
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'index.html'), html);
    count++;
    console.log(`  ✓ /${path}`);
}

console.log(`Prerendered ${count} route(s) with unique static meta.`);

// sitemap.xml — home + every prerendered route.
const urlEntry = (loc, lastmod, changefreq, priority) =>
    `  <url>\n    <loc>${loc}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority.toFixed(1)}</priority>\n  </url>`;

const entries = [
    urlEntry(`${SITE}/`, BUILD_DATE, 'monthly', 1.0),
    ...Object.entries(routes).map(([path, meta]) =>
        urlEntry(
            `${SITE}/${path}`,
            meta.article ? (meta.article.modified ?? meta.article.published) : BUILD_DATE,
            meta.changefreq ?? 'monthly',
            meta.priority ?? 0.5,
        ),
    ),
];

writeFileSync(
    join(DIST, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`,
);
console.log(`Wrote sitemap.xml with ${entries.length} URL(s).`);
