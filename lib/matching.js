const GENDERS = ["homme", "femme"];
const TARGETS = ["homme", "femme", "indifferent"];

const TOPICS = [
  "business",
  "amour",
  "vie",
  "amitie",
  "religion",
  "tout"
];

function preferences(raw) {
  if (
    !raw ||
    !GENDERS.includes(raw.gender) ||
    !TARGETS.includes(raw.target) ||
    !Array.isArray(raw.topics) ||
    raw.topics.length === 0 ||
    raw.topics.some(topic => !TOPICS.includes(topic))
  ) {
    return null;
  }

  const topics = [...new Set(raw.topics)];

  return {
    gender: raw.gender,
    target: raw.target,
    topics: topics.includes("tout") ? ["tout"] : topics
  };
}

function compatible(a, b) {
  const accepts = (target, gender) =>
    target === "indifferent" || target === gender;

  const sameTopic =
    a.topics.includes("tout") ||
    b.topics.includes("tout") ||
    a.topics.some(topic => b.topics.includes(topic));

  return (
    accepts(a.target, b.gender) &&
    accepts(b.target, a.gender) &&
    sameTopic
  );
}

function sharedTopic(a, b) {
  if (a.topics.includes("tout")) return b.topics[0];
  if (b.topics.includes("tout")) return a.topics[0];

  return a.topics.find(topic => b.topics.includes(topic)) || null;
}

module.exports = {
  preferences,
  compatible,
  sharedTopic
};