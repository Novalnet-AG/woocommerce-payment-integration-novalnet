<?php

/**
 * Novalnet_Invoice payment method integration
 *
 * @since 12.6.2
 * @package  woocommerce-novalnet-gateway/includes/wc-blocks
 * @category Class
 * @author   Novalnet
 */

defined('ABSPATH') || exit;

use Automattic\WooCommerce\Blocks\Payments\Integrations\AbstractPaymentMethodType;

/**
 * Novalnet_Invoice class.
 *
 * @extends AbstractPaymentMethodType
 */
final class Novalnet_Invoice extends AbstractPaymentMethodType
{
    /**
     * Payment method name defined by payment methods extending this class.
     *
     * @var string
     */
    protected $name = 'novalnet_invoice';

    /**
     * Initializes the payment method type.
     */
    public function initialize()
    {
        $this->settings = get_option('woocommerce_' . $this->name . '_settings', array());
    }

    /**
     * Returns if this payment method should be active. If false, the scripts will not be enqueued.
     *
     * @return boolean
     */
    public function is_active()
    {
        return ! empty($this->settings['enabled']) && 'yes' === $this->settings['enabled'];
    }

    /**
     * Returns an array of scripts/handles to be registered for this payment method.
     *
     * @return array
     */
    public function get_payment_method_script_handles()
    {
        $script_handle = novalnet()->helper()->register_payment_script($this->name);
        return array( $script_handle );
    }

    /**
     * Returns an array of key=>value pairs of data made available to the payment methods script.
     *
     * @return array
     */
    public function get_payment_method_data()
    {
        $data = novalnet()->helper()->get_payment_method_block_data($this->name);
        if (! empty($data)) {
            $duration = $this->settings['payment_duration'] ?? '';
            $data['ccd_payment_duration'] = '' === $duration ? 14 : (int) $duration;
            if ($data['ccd_payment_duration'] > 14) {
                $data['ccd_due_date'] = wc_novalnet_format_due_date($data['ccd_payment_duration']);
            }
        }
        return $data;
    }
}
