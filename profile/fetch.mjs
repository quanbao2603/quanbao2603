// Reads public GitHub data via GraphQL -> profile/data/github.json
// No token? Print a hint and exit 0 (render will use labeled sample data).
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cfg from './config.json' with { type: 'json' };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const token = process.env.PROFILE_TOKEN || process.env.GITHUB_TOKEN;

if (!token) {
    console.log('No GITHUB_TOKEN / PROFILE_TOKEN found - skipping fetch.');
    console.log('Render will use sample data (cards will show a "Sample data" label).');
    console.log('On GitHub Actions the built-in GITHUB_TOKEN is used automatically.');
    process.exit(0);
}

const QUERY = `
query($login: String!) {
  user(login: $login) {
    login name createdAt
    followers { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC,
                 orderBy: {field: PUSHED_AT, direction: DESC}) {
      totalCount
      nodes {
        name stargazerCount
        primaryLanguage { name color }
        languages(first: 10, orderBy: {field: SIZE, direction: DESC}) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
        Authorization: `bearer ${token}`,
        'Content-Type': 'application/json',
        'User-Agent': `${cfg.username}-profile-cards`
    },
    body: JSON.stringify({ query: QUERY, variables: { login: cfg.username } })
});
if (!res.ok) throw new Error(`GitHub API HTTP ${res.status}: ${await res.text()}`);
const json = await res.json();
if (json.errors) throw new Error('GraphQL: ' + JSON.stringify(json.errors));
const u = json.data.user;
if (!u) throw new Error(`User ${cfg.username} not found`);

const cc = u.contributionsCollection;
const stats = {
    commits: cc.totalCommitContributions,
    prs: cc.totalPullRequestContributions,
    issues: cc.totalIssueContributions,
    stars: u.repositories.nodes.reduce((s, r) => s + r.stargazerCount, 0),
    repos: u.repositories.totalCount
};

// Aggregate language sizes across owned public repos -> top 5 + Other, pct sums to 100
const sizes = new Map();
for (const r of u.repositories.nodes)
    for (const e of r.languages?.edges ?? [])
        sizes.set(e.node.name, (sizes.get(e.node.name) ?? 0) + e.size);
const total = [...sizes.values()].reduce((a, b) => a + b, 0);
let languages = [];
if (total > 0) {
    const sorted = [...sizes.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 5);
    const rest = sorted.slice(5).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) top.push(['Other', rest]);
    languages = top.map(([name, size]) => ({ name, pct: Math.floor((size / total) * 100), _rem: (size / total) * 100 % 1 }));
    let gap = 100 - languages.reduce((s, l) => s + l.pct, 0);
    for (const l of [...languages].sort((a, b) => b._rem - a._rem)) { if (gap-- <= 0) break; l.pct++; }
    languages.forEach(l => delete l._rem);
}

const out = {
    fetchedAt: new Date().toISOString(),
    user: { login: u.login, name: u.name, createdAt: u.createdAt, followers: u.followers.totalCount },
    stats, languages,
    calendar: cc.contributionCalendar
};
await mkdir(path.join(__dirname, 'data'), { recursive: true });
await writeFile(path.join(__dirname, 'data', 'github.json'), JSON.stringify(out, null, 2));
console.log('Fetched:', JSON.stringify(stats), '| contributions:', out.calendar.totalContributions);