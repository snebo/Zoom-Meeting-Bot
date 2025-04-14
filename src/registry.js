// stroe the meeting data
const registry = {};

function save(metadata) {
    registry[metadata.name] = metadata;
}

function get(metadata_name) {
    return registry[metadata_name];
}

module.exports = {
    save,
    get,
};