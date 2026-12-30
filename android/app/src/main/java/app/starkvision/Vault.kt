package app.starkvision

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/** The provider ID is public. Each credential and its exact destination share one sealed record. */
internal class Vault(context: Context) {
    private val storage = context.getSharedPreferences("connections", Context.MODE_PRIVATE)
    private val alias = "starkvision.profiles.v1"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val uses = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        generator.init(KeyGenParameterSpec.Builder(alias, uses)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256).build())
        return generator.generateKey()
    }

    fun active(): Profile? = storage.getString("active", null)?.let { read(Provider.valueOf(it)) }

    fun read(provider: Provider): Profile? {
        val record = storage.getString(provider.name, null) ?: return null
        val data = Base64.getDecoder().decode(record)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data, 0, 12))
        cipher.updateAAD(provider.name.toByteArray())
        val plain = cipher.doFinal(data, 12, data.size - 12)
        val json = JSONObject(String(plain, Charsets.UTF_8))
        return Profile.create(provider, json.getString("model"), json.getString("root"), json.getString("key"))
    }

    fun save(profile: Profile) {
        val json = JSONObject().put("model", profile.model).put("root", profile.root).put("key", profile.key)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.updateAAD(profile.provider.name.toByteArray())
        val data = cipher.iv + cipher.doFinal(json.toString().toByteArray())
        storage.edit().putString("active", profile.provider.name)
            .putString(profile.provider.name, Base64.getEncoder().encodeToString(data)).apply()
    }

    fun remove(provider: Provider) {
        val edit = storage.edit().remove(provider.name)
        if (storage.getString("active", null) == provider.name) edit.remove("active")
        edit.apply()
    }
}
