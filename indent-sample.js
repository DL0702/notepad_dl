function demo(items) {
    const out = []
    for (const it of items) {
        if (it.active) {
            out.push({
                id: it.id,
                name: String(it.name)
            })
        }
    }
    return out
}
