package com.clipfloat

data class Clip(
    val id: String,
    val title: String,
    val text: String,
    val created: Long,
    val pinned: Boolean = false
) {
    val length: Int get() = text.length
}
